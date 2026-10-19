import ExpoModulesCore
import EsewaSDK
import UIKit

public class KheldimEsewaModule: Module {
  private var session: EsewaSession?

  public func definition() -> ModuleDefinition {
    Name("KheldimEsewa")

    AsyncFunction("pay") { (options: [String: String], promise: Promise) in
      guard self.session == nil else {
        promise.reject("E_PAYMENT_BUSY", "An eSewa payment is already open.")
        return
      }
      guard let controller = self.appContext?.utilities?.currentViewController() else {
        promise.reject("E_NO_CONTROLLER", "Open the app before starting payment.")
        return
      }
      guard let clientId = options["clientId"], let secret = options["secretKey"],
        let amount = options["amount"], let name = options["productName"],
        let productId = options["productId"],
        let environment = options["environment"], ["test", "production"].contains(environment) else {
        promise.reject("E_PAYMENT_OPTIONS", "Invalid eSewa payment options.")
        return
      }
      let session = EsewaSession(promise: promise) { [weak self] in self?.session = nil }
      self.session = session
      session.sdk = EsewaSDK(inViewController: controller,
        environment: environment == "production" ? .production : .development, delegate: session)
      session.sdk?.initiatePayment(merchantId: clientId, merchantSecret: secret,
        productName: name, productAmount: amount, productId: productId,
        callbackUrl: options["callbackUrl"] ?? "", paymentProperties: nil)
    }.runOnQueue(.main)
  }
}

private final class EsewaSession: NSObject, EsewaSDKPaymentDelegate {
  var sdk: EsewaSDK?
  private var promise: Promise?
  private let finished: () -> Void

  init(promise: Promise, finished: @escaping () -> Void) {
    self.promise = promise
    self.finished = finished
  }

  func onEsewaSDKPaymentSuccess(info: [String: Any]) {
    DispatchQueue.main.async {
      var result: [String: String] = ["status": "success"]
      if let reference = info["referenceId"] as? String, !reference.isEmpty { result["reference"] = reference }
      self.promise?.resolve(result)
      self.complete()
    }
  }

  func onEsewaSDKPaymentError(errorDescription: String) {
    DispatchQueue.main.async {
      if errorDescription.lowercased().contains("cancel") {
        self.promise?.resolve(["status": "cancelled"])
      } else {
        self.promise?.reject("E_PAYMENT_FAILED", "eSewa could not complete this payment. Check payment status before retrying.")
      }
      self.complete()
    }
  }

  private func complete() {
    promise = nil
    sdk = nil
    finished()
  }
}
