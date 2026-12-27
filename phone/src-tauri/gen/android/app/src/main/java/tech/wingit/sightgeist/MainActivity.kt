package tech.wingit.sightgeist

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import com.google.firebase.messaging.FirebaseMessaging

// Sightgeist's chat page runs in the web view; this gives it two things the web can't do:
// open a link in the phone's real browser (Google refuses sign-in inside apps), and the
// Firebase token that lets the server send notifications (check-ins, reminders, meetings).
class MainActivity : TauriActivity() {
  @Volatile private var pushToken: String? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 26) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel("sightgeist", "Messages from Sightgeist", NotificationManager.IMPORTANCE_HIGH))
    }
    if (Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    }
    try {
      FirebaseMessaging.getInstance().token.addOnSuccessListener { pushToken = it }
    } catch (e: Exception) {
      // No Firebase project in this build: no notifications, the chat still works.
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(object {
      @JavascriptInterface fun pushToken(): String = pushToken ?: ""
      @JavascriptInterface fun openUrl(url: String) {
        if (url.startsWith("https://")) startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
      }
    }, "SightgeistAndroid")
  }
}
