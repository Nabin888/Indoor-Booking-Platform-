package expo.modules.kheldimesewa

import android.app.Activity
import android.content.Intent
import com.f1soft.esewasdk.ESewaConfiguration
import com.f1soft.esewasdk.ESewaPayment
import com.f1soft.esewasdk.ui.ESewaPaymentActivity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import org.json.JSONObject

class KheldimEsewaModule : Module() {
  private var pending: Promise? = null
  private val requestCode = 60481

  override fun definition() = ModuleDefinition {
    Name("KheldimEsewa")

    AsyncFunction("pay") { options: Map<String, String>, promise: Promise ->
      if (pending != null) {
        promise.reject("E_PAYMENT_BUSY", "An eSewa payment is already open.", null)
        return@AsyncFunction
      }
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("E_NO_ACTIVITY", "Open the app before starting payment.", null)
        return@AsyncFunction
      }
      val environment = options["environment"]
      if (environment != "test" && environment != "production") {
        promise.reject("E_ENVIRONMENT", "Invalid eSewa environment.", null)
        return@AsyncFunction
      }
      try {
        val configuration = ESewaConfiguration()
          .clientId(requireNotNull(options["clientId"]))
          .secretKey(requireNotNull(options["secretKey"]))
          .environment(if (environment == "production") ESewaConfiguration.ENVIRONMENT_PRODUCTION else ESewaConfiguration.ENVIRONMENT_TEST)
        val payment = ESewaPayment(
          requireNotNull(options["amount"]), requireNotNull(options["productName"]),
          requireNotNull(options["productId"]), options["callbackUrl"] ?: ""
        )
        val intent = Intent(activity, ESewaPaymentActivity::class.java).apply {
          putExtra(ESewaConfiguration.ESEWA_CONFIGURATION, configuration)
          putExtra(ESewaPayment.ESEWA_PAYMENT, payment)
        }
        pending = promise
        activity.startActivityForResult(intent, requestCode)
      } catch (error: Exception) {
        pending = null
        promise.reject("E_PAYMENT_START", "Could not open eSewa. Check payment status before retrying.", error)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, result ->
      if (result.requestCode == requestCode) {
        val promise = pending
        pending = null
        when (result.resultCode) {
          Activity.RESULT_CANCELED -> promise?.resolve(mapOf("status" to "cancelled"))
          Activity.RESULT_OK -> {
            val payload = result.data?.getStringExtra(ESewaPayment.EXTRA_RESULT_MESSAGE)
            val reference = try { JSONObject(payload ?: "{}").optString("referenceId").takeIf { it.isNotBlank() } } catch (_: Exception) { null }
            // A missing reference triggers product-ID reconciliation on the server.
            promise?.resolve(mapOf("status" to "success", "reference" to reference))
          }
          else -> promise?.reject("E_PAYMENT_FAILED", "eSewa could not complete this payment. Check payment status before retrying.", null)
        }
      }
    }

    OnDestroy {
      pending?.reject("E_PAYMENT_INTERRUPTED", "Payment was interrupted. Check its status in My Bookings.", null)
      pending = null
    }
  }
}
