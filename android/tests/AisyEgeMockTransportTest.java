package space.aisy.app;

public final class AisyEgeMockTransportTest {
    private static final String ATTEMPTS = "/api/v1/ege-mocks/attempts";
    private static final String ID = "d6d40d02-e6cf-4e31-81e4-1cb4a90ac5aa";
    private static final String ATTEMPT = ATTEMPTS + "/" + ID;
    private static final String FEEDBACK = "text-estimate-v1";

    public static void main(String[] args) {
        switch (args[0]) {
            case "paths" -> paths();
            case "headers" -> headers();
            case "timeouts" -> timeouts();
            default -> throw new AssertionError("Unknown group: " + args[0]);
        }
        System.out.println("Native exam transport " + args[0] + " passed");
    }

    private static void paths() {
        accepted(ATTEMPTS + "/current", "GET", null);
        accepted(ATTEMPTS + "/history", "GET", null);
        accepted(ATTEMPTS + "/history", "GET", "attemptId=" + ID);
        accepted(ATTEMPT, "GET", null);
        accepted(ATTEMPT + "/result", "GET", null);
        accepted(ATTEMPTS, "POST", null);
        accepted(ATTEMPT + "/draft", "PUT", null);
        for (String action : new String[] {
            "written/submit", "oral/start", "oral/stage", "oral/submit", "assessment/run", "assessment/retry",
        }) accepted(ATTEMPT + "/" + action, "POST", null);

        denied(ATTEMPTS, "GET", null);
        denied(ATTEMPT, "DELETE", null);
        denied(ATTEMPT + "/result", "POST", null);
        denied(ATTEMPT + "/draft", "POST", null);
        denied(ATTEMPT + "/oral/start", "PUT", null);
        denied(ATTEMPT + "/assessment/run/extra", "POST", null);
        denied(ATTEMPTS + "/someone-else/result", "GET", null);
        denied(ATTEMPTS + "/d6d40d02-e6cf-9e31-81e4-1cb4a90ac5aa/result", "GET", null);
        denied(ATTEMPTS + "/current", "GET", "");
        denied(ATTEMPTS + "/history", "GET", "attemptId=" + ID + "&attemptId=" + ID);
        denied(ATTEMPTS + "/history", "GET", "attemptId=" + ID + "&limit=1");
        denied(ATTEMPTS + "/history", "GET", "attemptId=");
        denied(ATTEMPT + "/result", "GET", "attemptId=" + ID);
        denied(ATTEMPTS, "POST", "attemptId=" + ID);
    }

    private static void headers() {
        require(AisyEgeMockTransport.validHeaders("GET", null, FEEDBACK), "read without operation key");
        require(!AisyEgeMockTransport.validHeaders("GET", ID, FEEDBACK), "operation key rejected on read");
        require(!AisyEgeMockTransport.validHeaders("GET", null, null), "feedback required");
        require(!AisyEgeMockTransport.validHeaders("GET", null, "other"), "unknown feedback rejected");
        for (String method : new String[] { "POST", "PUT" }) {
            require(AisyEgeMockTransport.validHeaders(method, ID, FEEDBACK), "valid operation key on " + method);
            require(!AisyEgeMockTransport.validHeaders(method, null, FEEDBACK), "operation key required on " + method);
            require(!AisyEgeMockTransport.validHeaders(method, "invalid", FEEDBACK), "invalid key rejected on " + method);
            require(!AisyEgeMockTransport.validHeaders(method, ID + ", " + ID, FEEDBACK), "one key on " + method);
        }
    }

    private static void timeouts() {
        // Both items permit up to three provider calls at 45 and 60 seconds respectively.
        int providerBudget = 3 * (45 + 60);
        int run = AisyEgeMockTransport.assessmentTimeoutSeconds(ATTEMPT + "/assessment/run", "POST");
        int retry = AisyEgeMockTransport.assessmentTimeoutSeconds(ATTEMPT + "/assessment/retry", "POST");
        require(run > providerBudget, "assessment run must exceed the combined provider budget: " + run);
        require(retry > providerBudget, "assessment retry must exceed the combined provider budget: " + retry);
        require(AisyEgeMockTransport.assessmentTimeoutSeconds(ATTEMPT + "/assessment/run", "GET") == 0, "unavailable read");
        require(AisyEgeMockTransport.assessmentTimeoutSeconds(ATTEMPT + "/written/submit", "POST") == 0, "submission stays short");
        require(AisyEgeMockTransport.assessmentTimeoutSeconds(ATTEMPT + "/result", "GET") == 0, "result stays short");
    }

    private static void accepted(String path, String method, String query) {
        require(AisyEgeMockTransport.allows(path, method, query), method + " " + path + " " + query + " should pass");
    }

    private static void denied(String path, String method, String query) {
        require(!AisyEgeMockTransport.allows(path, method, query), method + " " + path + " " + query + " should fail");
    }

    private static void require(boolean condition, String description) {
        if (!condition) throw new AssertionError(description);
    }
}
