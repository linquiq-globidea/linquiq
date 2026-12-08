Pod::Spec.new do |s|
  s.name           = 'LinquiqNoiseSuppression'
  s.version        = '1.0.0'
  s.summary        = 'Native iOS voice processing for Linquiq recordings'
  s.description    = "Provides microphone recording with Apple's built-in voice processing for improved Whisper transcription in noisy environments"
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
