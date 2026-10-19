# eSewa vendor binaries

These are unmodified binaries distributed through eSewa's official developer documentation.
They are not authored by Kheldim. Use remains subject to eSewa's merchant/SDK terms.
Do not treat this wrapper's source as a license to redistribute the SDK independently.

- Android: `esewasdk-release.aar` from the official Flutter SDK 2.3.0 distribution,
  linked at https://developer.esewa.com.np/pages/Flutter.
  SHA-256: `68e51dd1b314388db442cb8866361690649c3d173fecd8db502e6433dba19b76`.
  The local Maven packaging only changes dependency resolution; the AAR is unmodified.
- iOS: `EsewaSDK.xcframework.zip`, linked at https://developer.esewa.com.np/pages/iOS.
  Download archive SHA-256: `7b209b97491c1aa07720c9bdc1b0d2a5419e4d1080b9337b79c5afee2c8c1e74`.
  Contains arm64 device and arm64/x86_64 simulator slices with Swift interfaces.

Downloaded 19 October 2026. The bridge follows the APIs in these artifacts, including
the iOS `paymentProperties` argument omitted in older documentation snippets.
The SDK owns its login/payment UI; Kheldim does not collect eSewa passwords, MPINs, or OTPs.
