package space.aisy.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONException;
import org.json.JSONObject;

/** Only native authority records use this key and no-backup file. */
final class AisyAuthorityFile {
    private static final String ALIAS = "aisy.android.authority.v1";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final byte[] CONTEXT = "Aisy Android authority v1".getBytes(StandardCharsets.UTF_8);
    private static final int IV_LENGTH = 12;
    private final AtomicFile file;

    AisyAuthorityFile(Context context) {
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), "aisy-android-authority"));
    }

    private static KeyStore keyStore() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private static SecretKey key(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = keyStore();
        SecretKey existing = (SecretKey) store.getKey(ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new GeneralSecurityException("Authority key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    JSONObject read() throws IOException, GeneralSecurityException, JSONException {
        byte[] bytes;
        try {
            bytes = file.readFully();
        } catch (FileNotFoundException empty) {
            return new JSONObject();
        }
        if (bytes.length < IV_LENGTH + 16 || bytes.length > 4096) {
            throw new GeneralSecurityException("Invalid authority record");
        }
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Arrays.copyOf(bytes, IV_LENGTH)));
        cipher.updateAAD(CONTEXT);
        return new JSONObject(new String(cipher.doFinal(bytes, IV_LENGTH, bytes.length - IV_LENGTH),
            StandardCharsets.UTF_8));
    }

    void write(JSONObject record) throws IOException, GeneralSecurityException {
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(CONTEXT);
        byte[] iv = cipher.getIV();
        if (iv.length != IV_LENGTH) throw new GeneralSecurityException("Invalid authority nonce");
        byte[] ciphertext = cipher.doFinal(record.toString().getBytes(StandardCharsets.UTF_8));

        FileOutputStream output = file.startWrite();
        try {
            output.write(iv);
            output.write(ciphertext);
            file.finishWrite(output);
        } catch (IOException error) {
            file.failWrite(output);
            throw error;
        }
    }

    void clear() throws IOException, GeneralSecurityException {
        // Removing this dedicated key also invalidates an older record if unlink fails.
        keyStore().deleteEntry(ALIAS);
        file.delete();
    }
}
