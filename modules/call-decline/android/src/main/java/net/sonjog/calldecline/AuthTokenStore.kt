package net.sonjog.calldecline

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The signed-in user's access token (JWT), for declines sent while the app is not
 * running. The app saves it here whenever the session changes (src/call/index.ts).
 *
 * The app's own copy lives in expo-secure-store, which native code cannot read. This
 * copy is encrypted with an AES key that never leaves the Android Keystore, and only
 * the ciphertext is written to SharedPreferences. A backup restored to another phone
 * carries the ciphertext but not the key, so it simply fails to decrypt: the decline
 * then goes out with the push token alone, which the backend also accepts.
 *
 * The token is never logged.
 */
object AuthTokenStore {
  private const val TAG = "CallDecline"
  private const val KEYSTORE = "AndroidKeyStore"
  private const val KEY_ALIAS = "net.sonjog.calldecline.authToken"
  private const val PREFS = "net.sonjog.calldecline.auth"
  private const val KEY_VALUE = "token"
  private const val TRANSFORMATION = "AES/GCM/NoPadding"
  private const val TAG_BITS = 128

  /** Saves the token, or forgets it when [token] is null (signed out). */
  fun save(context: Context, token: String?) {
    val prefs = prefs(context)
    if (token.isNullOrEmpty()) {
      prefs.edit().remove(KEY_VALUE).apply()
      return
    }
    try {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, keyForWriting())
      val sealed = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
      val stored = encode(cipher.iv) + ":" + encode(sealed)
      prefs.edit().putString(KEY_VALUE, stored).apply()
    } catch (error: Exception) {
      // Better no token than a stale one: declines still work with the push token.
      Log.w(TAG, "could not save the access token: ${error.javaClass.simpleName}")
      prefs.edit().remove(KEY_VALUE).apply()
    }
  }

  /** The saved token, or null if there is none or it cannot be decrypted. */
  fun read(context: Context): String? {
    val prefs = prefs(context)
    val stored = prefs.getString(KEY_VALUE, null) ?: return null
    return try {
      val parts = stored.split(":", limit = 2)
      require(parts.size == 2) { "bad format" }
      val key = existingKey() ?: throw IllegalStateException("key missing")
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, decode(parts[0])))
      String(cipher.doFinal(decode(parts[1])), Charsets.UTF_8)
    } catch (error: Exception) {
      Log.w(TAG, "saved access token unreadable; dropping it: ${error.javaClass.simpleName}")
      prefs.edit().remove(KEY_VALUE).apply()
      null
    }
  }

  private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  private fun existingKey(): SecretKey? = keyStore().getKey(KEY_ALIAS, null) as? SecretKey

  private fun keyForWriting(): SecretKey {
    existingKey()?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(
      KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        // No user authentication: a decline on the lock screen must be able to read it.
        .build(),
    )
    return generator.generateKey()
  }

  private fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)

  private fun decode(text: String): ByteArray = Base64.decode(text, Base64.NO_WRAP)

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
