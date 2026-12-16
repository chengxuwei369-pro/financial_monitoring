import Foundation
import CoreImage

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

guard CommandLine.arguments.count == 3 else {
    fail("用法：swift scripts/phone-qr.swift 手机网址 输出文件.png")
}
let address = CommandLine.arguments[1]
let destination = URL(fileURLWithPath: CommandLine.arguments[2])
guard let filter = CIFilter(name: "CIQRCodeGenerator") else {
    fail("此 Mac 无法生成二维码。")
}
filter.setValue(Data(address.utf8), forKey: "inputMessage")
filter.setValue("M", forKey: "inputCorrectionLevel")
guard let code = filter.outputImage else { fail("二维码生成失败。") }

// Retain at least four white modules on all sides and integer-sized pixels.
let background = CIImage(color: .white).cropped(to: code.extent.insetBy(dx: -4, dy: -4))
let image = code.composited(over: background)
    .transformed(by: CGAffineTransform(scaleX: 14, y: 14))
let context = CIContext()
guard let png = context.pngRepresentation(of: image, format: .RGBA8,
                                          colorSpace: CGColorSpaceCreateDeviceRGB()),
      let rendered = CIImage(data: png),
      let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: context, options: nil),
      let detected = detector.features(in: rendered).first as? CIQRCodeFeature,
      detected.messageString == address else {
    fail("二维码反解校验失败，未替换现有文件。")
}

do {
    try png.write(to: destination, options: .atomic)
} catch {
    fail("无法保存二维码，请检查输出目录的写入权限。")
}
