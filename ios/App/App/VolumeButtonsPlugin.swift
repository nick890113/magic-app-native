import Foundation
import Capacitor
import AVFoundation
import MediaPlayer
import UIKit

// 音量鍵監聽：攔截系統音量變化事件傳給 JS，並用隱藏 MPVolumeView 盡量壓掉系統 HUD。
@objc(VolumeButtonsPlugin)
public class VolumeButtonsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VolumeButtonsPlugin"
    public let jsName = "VolumeButtons"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "batteryLevel", returnType: CAPPluginReturnPromise)
    ]

    private var lastVolume: Float = 0.5
    private var volumeView: MPVolumeView?
    private var observing = false

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            do {
                try AVAudioSession.sharedInstance().setActive(true)
            } catch {}
            self.lastVolume = AVAudioSession.sharedInstance().outputVolume
            if self.volumeView == nil, let webView = self.bridge?.webView {
                let vv = MPVolumeView(frame: CGRect(x: -100, y: -100, width: 1, height: 1))
                vv.alpha = 0.01
                vv.isUserInteractionEnabled = false
                webView.superview?.addSubview(vv)
                self.volumeView = vv
            }
            if !self.observing {
                self.observing = true
                AVAudioSession.sharedInstance().addObserver(
                    self, forKeyPath: "outputVolume", options: [.new], context: nil)
            }
            call.resolve()
        }
    }

    @objc func batteryLevel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIDevice.current.isBatteryMonitoringEnabled = true
            call.resolve(["level": UIDevice.current.batteryLevel])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        if observing {
            AVAudioSession.sharedInstance().removeObserver(self, forKeyPath: "outputVolume")
            observing = false
        }
        call.resolve()
    }

    public override func observeValue(forKeyPath keyPath: String?,
                                      of object: Any?,
                                      change: [NSKeyValueChangeKey: Any]?,
                                      context: UnsafeMutableRawPointer?) {
        guard keyPath == "outputVolume",
              let newVolume = change?[.newKey] as? Float else { return }
        if newVolume > lastVolume {
            notifyListeners("volumeUp", data: ["volume": newVolume])
        } else if newVolume < lastVolume {
            notifyListeners("volumeDown", data: ["volume": newVolume])
        }
        lastVolume = newVolume
    }

    deinit {
        if observing {
            AVAudioSession.sharedInstance().removeObserver(self, forKeyPath: "outputVolume")
        }
    }
}
