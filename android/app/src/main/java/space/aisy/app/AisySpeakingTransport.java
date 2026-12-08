package space.aisy.app;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class AisySpeakingTransport {
    private static final String BASE = "/api/v1/speaking/";
    private static final String UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
    private static final Pattern UUID_V4 = Pattern.compile(
        "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
    );
    private static final Pattern SESSION_BASE = Pattern.compile(BASE + "task-[1-4]/sessions");
    private static final Pattern SESSION = Pattern.compile(BASE + "task-([1-4])/sessions/" + UUID + "(.*)");
    private static final Pattern FULL = Pattern.compile(BASE + "full-sessions/" + UUID + "(.*)");
    private static final Pattern CALIBRATION_COMPLETE = Pattern.compile(BASE + "accent-profile/calibration/" + UUID + "/complete");
    private static final Pattern DURATION = Pattern.compile("[0-9]{1,3}(?:\\.[0-9]{1,16})?");
    private static final int WAV_HEADER_BYTES = 44;
    private static final int WAV_BYTES_PER_SECOND = 32000;
    static final String TTS = "/api/v1/tts";
    static final String EVALUATION = "/api/v1/ai/evaluate-speaking";
    static final String CALIBRATION_SAMPLE = BASE + "calibration-samples";
    static final String ASSESSMENT = "/pronunciation-assessment";
    static final String CONTENT_TYPE = "content-type";
    static final String ASSESSMENT_KEY = "x-speaking-assessment-key";
    static final String TASK = "x-speaking-task";
    static final String ITEM = "x-speaking-item";
    static final String LOCALE = "x-speech-locale";
    static final String DURATION_SECONDS = "x-audio-duration-seconds";
    static final String IDEMPOTENCY = "idempotency-key";

    private AisySpeakingTransport() {}

    static boolean allows(String route, String method) {
        switch (method) {
            case "GET":
                if (route.equals(BASE + "pronunciation-assessments/status") || route.equals(BASE + "accent-profile")
                    || route.equals(BASE + "calibration-consent") || route.equals(BASE + "learning-report")) return true;
                Matcher task = SESSION.matcher(route);
                Matcher full = FULL.matcher(route);
                return (task.matches() && task.group(2).isEmpty()) || (full.matches() && full.group(1).isEmpty());
            case "PUT":
                return route.equals(BASE + "accent-profile") || route.equals(BASE + "calibration-consent");
            case "POST":
                return allowsPost(route);
            default:
                return false;
        }
    }

    private static boolean allowsPost(String route) {
        if (route.equals(EVALUATION) || route.equals("/api/v1/ai/generate-speaking-sample")
            || route.equals(BASE + "accent-profile/calibration") || route.equals(CALIBRATION_SAMPLE)
            || SESSION_BASE.matcher(route).matches() || route.equals(BASE + "full-sessions")
            || CALIBRATION_COMPLETE.matcher(route).matches()) return true;
        Matcher full = FULL.matcher(route);
        if (full.matches()) {
            return switch (full.group(1)) {
                case "/stage", "/responses", "/submit", "/evaluation", ASSESSMENT -> true;
                default -> false;
            };
        }
        Matcher task = SESSION.matcher(route);
        if (!task.matches()) return false;
        String suffix = task.group(2);
        if ("/assistance".equals(suffix) || ASSESSMENT.equals(suffix)) return true;
        return switch (task.group(1)) {
            case "1", "4" -> "/complete".equals(suffix);
            case "2" -> suffix.matches("/questions/[1-4]/complete");
            case "3" -> suffix.matches("/answers/[1-5]/complete");
            default -> false;
        };
    }

    static boolean isWavUpload(String route) {
        return CALIBRATION_SAMPLE.equals(route) || route.endsWith(ASSESSMENT);
    }

    static int wavLimit(String route, String suppliedTask) {
        if (CALIBRATION_SAMPLE.equals(route)) return WAV_HEADER_BYTES + 180 * WAV_BYTES_PER_SECOND;
        Matcher task = SESSION.matcher(route);
        String taskType = task.matches() ? task.group(1) : suppliedTask != null ? suppliedTask : "";
        int seconds = switch (taskType) {
            case "1" -> 90;
            case "2" -> 20;
            case "3" -> 40;
            case "4" -> 180;
            default -> 0;
        };
        return seconds > 0 ? WAV_HEADER_BYTES + seconds * WAV_BYTES_PER_SECOND : 0;
    }

    static boolean isAudioHeader(String name) {
        return name.equals(ASSESSMENT_KEY) || name.equals(TASK) || name.equals(ITEM)
            || name.equals(LOCALE) || name.equals(DURATION_SECONDS);
    }

    static boolean validWavHeaders(String route, String contentType, String key, String task, String item,
                                   String locale, String duration, String calibrationKey) {
        if (!"audio/wav".equals(contentType)) return false;
        if (CALIBRATION_SAMPLE.equals(route)) {
            return calibrationKey != null && UUID_V4.matcher(calibrationKey).matches() && key == null
                && task == null && item == null && locale == null && duration == null;
        }
        if (calibrationKey != null || key == null || !UUID_V4.matcher(key).matches()
            || (!"en-GB".equals(locale) && !"en-US".equals(locale)) || duration == null
            || !DURATION.matcher(duration).matches()) return false;
        Matcher standalone = SESSION.matcher(route);
        if (standalone.matches()) {
            if (task != null) return false;
            task = standalone.group(1);
        }
        return switch (task == null ? "" : task) {
            case "1", "4" -> item == null;
            case "2" -> item != null && item.matches("[1-4]");
            case "3" -> item != null && item.matches("[1-5]");
            default -> false;
        };
    }

    static boolean validWav(byte[] audio, int limit, String declaredDuration) {
        if (audio.length < WAV_HEADER_BYTES + WAV_BYTES_PER_SECOND || audio.length > limit
            || audio.length % 2 != 0) return false;
        int dataLength = audio.length - WAV_HEADER_BYTES;
        ByteBuffer header = ByteBuffer.wrap(audio).order(ByteOrder.LITTLE_ENDIAN);
        // The shared client encoder emits exactly this PCM layout.
        if (header.getInt() != 0x46464952 || header.getInt() != audio.length - 8
            || header.getInt() != 0x45564157 || header.getInt() != 0x20746d66 || header.getInt() != 16
            || header.getShort() != 1 || header.getShort() != 1 || header.getInt() != 16000
            || header.getInt() != WAV_BYTES_PER_SECOND || header.getShort() != 2 || header.getShort() != 16
            || header.getInt() != 0x61746164 || header.getInt() != dataLength) return false;
        if (declaredDuration == null) return true;
        double actual = (double) dataLength / WAV_BYTES_PER_SECOND;
        double declared = Double.parseDouble(declaredDuration);
        return declared >= 1 && declared <= (limit - WAV_HEADER_BYTES) / WAV_BYTES_PER_SECOND
            && Math.abs(actual - declared) <= 1;
    }
}
