package expo.modules.callservice

import com.oney.WebRTCModule.WebRTCModule
import org.json.JSONObject
import org.webrtc.PeerConnection
import org.webrtc.RtcCertificatePem
import java.security.MessageDigest
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.util.UUID

/**
 * A long-lived DTLS certificate for this device, so its WebRTC key (and the safety code)
 * stays the same between calls and app restarts.
 *
 * react-native-webrtc can generate certificates but keeps them in memory only, in a private
 * map, and has no API to load a saved one. So we generate and parse the PEM here (with
 * WebRTC's own RtcCertificatePem), hand it to JS to keep in expo-secure-store, and put it
 * into react-native-webrtc's map by reflection. JS then passes the returned certificateId
 * in RTCPeerConnection's `certificates`, which react-native-webrtc looks up in that map.
 * The field is kept in release builds by proguard-rules.pro.
 */
object DtlsCertificates {
  /** WebRTC's native code takes milliseconds here, although the Java API reads like seconds. */
  private const val LIFETIME_MS = 365L * 24 * 60 * 60 * 1000
  private const val RENEW_BEFORE_MS = 7L * 24 * 60 * 60 * 1000

  /**
   * [saved] is the JSON returned earlier as "saved", or null. The result has certificateId,
   * expires (ms since epoch) and fingerprints; plus "saved" when a new certificate was made
   * (the caller must store it).
   */
  fun load(saved: String?): Map<String, Any> {
    val existing = saved?.let(::parse)?.takeIf { (_, cert) ->
      cert.notAfter.time > System.currentTimeMillis() + RENEW_BEFORE_MS
    }
    val (pem, cert) = existing ?: generate()

    val certificateId = UUID.randomUUID().toString()
    register(certificateId, pem)

    val result = mutableMapOf<String, Any>(
      "certificateId" to certificateId,
      "expires" to cert.notAfter.time.toDouble(),
      "fingerprints" to listOf(mapOf("algorithm" to "sha-256", "value" to fingerprint(cert)))
    )
    if (existing == null) {
      result["saved"] = JSONObject()
        .put("privateKey", pem.privateKey)
        .put("certificate", pem.certificate)
        .toString()
    }
    return result
  }

  private fun generate(): Pair<RtcCertificatePem, X509Certificate> {
    val pem = RtcCertificatePem.generateCertificate(PeerConnection.KeyType.ECDSA, LIFETIME_MS)
    return pem to x509(pem)
  }

  /** null if the saved value is unreadable: a new certificate is made instead. */
  private fun parse(json: String): Pair<RtcCertificatePem, X509Certificate>? =
    try {
      val o = JSONObject(json)
      val pem = RtcCertificatePem(o.getString("privateKey"), o.getString("certificate"))
      pem to x509(pem)
    } catch (e: Exception) {
      null
    }

  private fun x509(pem: RtcCertificatePem): X509Certificate =
    CertificateFactory.getInstance("X.509")
      .generateCertificate(pem.certificate.byteInputStream()) as X509Certificate

  /** Same format as the a=fingerprint line: "AB:CD:...". */
  private fun fingerprint(cert: X509Certificate): String =
    MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString(":") { "%02X".format(it) }

  @Suppress("UNCHECKED_CAST")
  private fun register(certificateId: String, pem: RtcCertificatePem) {
    val field = WebRTCModule::class.java.getDeclaredField("mCertificates")
    field.isAccessible = true
    val certificates = field.get(null) as MutableMap<String, RtcCertificatePem>
    synchronized(certificates) {
      certificates[certificateId] = pem
    }
  }
}
