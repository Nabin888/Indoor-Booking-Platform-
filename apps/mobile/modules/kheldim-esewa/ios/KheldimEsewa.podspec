Pod::Spec.new do |s|
  s.name = 'KheldimEsewa'
  s.version = '1.0.0'
  s.summary = 'Kheldim native eSewa payment bridge'
  s.description = 'Expo module wrapping the official eSewa iOS SDK.'
  s.license = { :type => 'Proprietary' }
  s.author = 'Kheldim'
  s.homepage = 'https://developer.esewa.com.np/pages/iOS'
  s.source = { :git => '' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.vendored_frameworks = 'Frameworks/EsewaSDK.xcframework'
  s.frameworks = 'UIKit', 'SystemConfiguration'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
