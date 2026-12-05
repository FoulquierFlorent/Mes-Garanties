require 'xcodeproj'
project = Xcodeproj::Project.new('Capture.xcodeproj')
target = project.new_target(:ui_test_bundle, 'Capture', :ios, '16.0')
target.build_configurations.each do |c|
  c.build_settings.merge!({
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.mesgaranties.privatecapture',
    'PRODUCT_NAME' => 'Capture', 'SWIFT_VERSION' => '5.0',
    'GENERATE_INFOPLIST_FILE' => 'YES', 'TARGETED_DEVICE_FAMILY' => '2',
    'INFOPLIST_KEY_NSAppTransportSecurity_NSAllowsLocalNetworking' => 'YES'
  })
end
source = project.main_group.new_file('Capture.swift')
target.source_build_phase.add_file_reference(source)
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target)
scheme.add_test_target(target)
scheme.save_as(project.path, 'Capture', true)
