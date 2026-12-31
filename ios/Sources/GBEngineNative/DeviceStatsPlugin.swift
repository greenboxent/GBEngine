import Foundation
import Capacitor
import UIKit
import WebKit

// Debug aids, the iOS counterpart of each game's Android DeviceStatsPlugin.java: which device this is, its memory, and a
// crash log kept in the app's Documents folder (visible in the Files app in test builds: see scripts/ios-config.mjs).
@objc(DeviceStatsPlugin)
public class DeviceStatsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DeviceStatsPlugin"
    public let jsName = "DeviceStats"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "memory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "log", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "screenTree", returnType: CAPPluginReturnPromise)
    ]

    private let logLimit: UInt64 = 2_000_000 // bytes; rolled over to crashlog.old.txt past this
    private let logQueue = DispatchQueue(label: "gbengine.crashlog")
    private let mb: UInt64 = 1024 * 1024

    private var totalMb: UInt64 { ProcessInfo.processInfo.physicalMemory / mb }

    /// "iPhone14,6", "iPad12,1" ...
    private var machine: String {
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { raw in
            String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
    }

    @objc func info(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve([
                "manufacturer": "Apple",
                "model": self.machine,
                "device": UIDevice.current.model,
                "osName": UIDevice.current.systemName,
                "androidVersion": UIDevice.current.systemVersion, // the field's name is shared with Android: it is the OS version
                "sdk": 0,
                "totalMb": Int(self.totalMb),
                "lowRamDevice": false
            ])
        }
    }

    /// Sizes in MB. usedMb = the whole device (total - free and reclaimable); appMb = the app's own process only (the web
    /// content runs in a process of its own, which an app cannot measure).
    @objc func memory(_ call: CAPPluginCall) {
        var vm = vm_statistics64()
        var vmCount = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.stride / MemoryLayout<integer_t>.stride)
        let vmResult = withUnsafeMutablePointer(to: &vm) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(vmCount)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &vmCount)
            }
        }
        var page: vm_size_t = 0
        host_page_size(mach_host_self(), &page)
        let pages = UInt64(vm.free_count) + UInt64(vm.inactive_count) + UInt64(vm.purgeable_count)
        let availMb = vmResult == KERN_SUCCESS ? pages * UInt64(page) / mb : 0

        var task = task_vm_info_data_t()
        var taskCount = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.stride / MemoryLayout<natural_t>.stride)
        let taskResult = withUnsafeMutablePointer(to: &task) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(taskCount)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &taskCount)
            }
        }
        let appMb = taskResult == KERN_SUCCESS ? UInt64(task.phys_footprint) / mb : 0

        DispatchQueue.main.async {
            let device = UIDevice.current
            device.isBatteryMonitoringEnabled = true
            call.resolve([
                "usedMb": Int(self.totalMb > availMb ? self.totalMb - availMb : 0),
                "appMb": Int(appMb),
                "availMb": Int(availMb),
                "totalMb": Int(self.totalMb),
                "lowMemory": false,
                "batteryPct": Int((device.batteryLevel * 100).rounded()),
                "charging": device.batteryState == .charging || device.batteryState == .full,
                "thermal": ProcessInfo.processInfo.thermalState.rawValue // 0 nominal .. 3 critical
            ])
        }
    }

    /// What a web page on screen has laid out, and where (run inside a full-screen ad's own page).
    private let pageReport = #"""
    (() => {
      const at = e => { const b = e.getBoundingClientRect(); return Math.round(b.x) + ',' + Math.round(b.y) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height); };
      const viewport = document.querySelector('meta[name=viewport]');
      const out = [
        'page ' + innerWidth + 'x' + innerHeight + ' screen ' + screen.width + 'x' + screen.height + ' orientation ' + window.orientation + ' scroll ' + scrollX + ',' + scrollY,
        'viewport ' + (viewport ? viewport.content : 'none'),
        'html ' + at(document.documentElement) + ' body ' + (document.body ? at(document.body) : 'none')
      ];
      const all = [...document.querySelectorAll('body *')].filter(e => !/^(SCRIPT|STYLE|META|LINK)$/.test(e.tagName) && !e.parentElement.closest('svg'));
      out.push(all.length + ' elements');
      for (const e of all.slice(0, 60)) {
        const style = getComputedStyle(e);
        let line = e.tagName + ' ' + at(e) + ' ' + style.position;
        if (style.display === 'none') line += ' display-none';
        if (style.visibility !== 'visible') line += ' ' + style.visibility;
        if (style.opacity !== '1') line += ' opacity ' + style.opacity;
        if (style.transform !== 'none') line += ' ' + style.transform;
        if (e.tagName === 'IMG') line += ' file ' + e.naturalWidth + 'x' + e.naturalHeight + (e.complete ? '' : ' still loading');
        if (e.tagName === 'svg') line += ' viewBox ' + e.getAttribute('viewBox') + ' width ' + e.getAttribute('width') + ' height ' + e.getAttribute('height');
        if (style.backgroundImage.startsWith('url')) line += ' background-image';
        out.push(line);
      }
      for (const r of performance.getEntriesByType('resource').slice(-15))
        out.push('fetched ' + r.initiatorType + ' ' + r.name.split('?')[0].slice(-45) + ' ' + Math.round(r.duration) + 'ms ' + (r.decodedBodySize || '?') + 'b');
      return out.join('\n');
    })()
    """#

    /// Debug: where everything on screen is, `delay` seconds from now. For looking at a full-screen ad from outside, with no
    /// Mac to inspect it with.
    @objc func screenTree(_ call: CAPPluginCall) {
        let delay = call.getDouble("delay") ?? 0
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            var lines: [String] = []
            var pages: [WKWebView] = [] // web views that are not the game's own: the ad's
            func rect(_ r: CGRect) -> String { "\(Int(r.origin.x)),\(Int(r.origin.y)) \(Int(r.width))x\(Int(r.height))" }
            func walk(_ view: UIView, _ depth: Int) {
                if lines.count >= 90 || depth > 12 { return }
                var line = String(repeating: " ", count: depth) + String(describing: type(of: view)) + " " + rect(view.convert(view.bounds, to: nil))
                if view.isHidden { line += " hidden" }
                if view.alpha < 1 { line += " alpha \(view.alpha)" }
                if !view.transform.isIdentity { line += " transformed" }
                if let web = view as? WKWebView {
                    let scroll = web.scrollView
                    line += " scrolled \(Int(scroll.contentOffset.x)),\(Int(scroll.contentOffset.y)) content \(Int(scroll.contentSize.width))x\(Int(scroll.contentSize.height))"
                    lines.append(line)
                    if web !== self.bridge?.webView { pages.append(web) }
                    return // (its insides are WebKit's own)
                }
                lines.append(line)
                for sub in view.subviews { walk(sub, depth + 1) }
            }
            lines.append("screen \(rect(UIScreen.main.bounds))")
            var controller = self.bridge?.viewController?.view.window?.rootViewController ?? self.bridge?.viewController
            while let shown = controller {
                lines.append("controller \(String(describing: type(of: shown))) allows \(shown.supportedInterfaceOrientations.rawValue)")
                controller = shown.presentedViewController
            }
            for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
                lines.append("orientation \(scene.interfaceOrientation.rawValue)")
                for window in scene.windows {
                    lines.append("window \(rect(window.frame)) level \(window.windowLevel.rawValue)\(window.isHidden ? " hidden" : "")")
                    walk(window, 1)
                }
            }
            let asked = DispatchGroup()
            for page in pages {
                asked.enter()
                page.evaluateJavaScript(self.pageReport) { result, error in
                    let text = result as? String ?? "page not readable: \(error?.localizedDescription ?? "no answer")"
                    lines.append(contentsOf: text.components(separatedBy: "\n"))
                    asked.leave()
                }
            }
            asked.notify(queue: .main) { call.resolve(["lines": lines]) }
        }
    }

    /// Appends one line to Documents/crashlog.txt and forces it to disk, so it is still there after a hang.
    @objc func log(_ call: CAPPluginCall) {
        let line = call.getString("line") ?? ""
        logQueue.async {
            defer { call.resolve() }
            let files = FileManager.default
            guard let dir = files.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
            let file = dir.appendingPathComponent("crashlog.txt")
            if !files.fileExists(atPath: file.path) { files.createFile(atPath: file.path, contents: nil) }
            guard var out = try? FileHandle(forWritingTo: file) else { return }
            if let size = try? out.seekToEnd(), size > self.logLimit {
                try? out.close()
                let old = dir.appendingPathComponent("crashlog.old.txt")
                try? files.removeItem(at: old)
                try? files.moveItem(at: file, to: old)
                files.createFile(atPath: file.path, contents: nil)
                guard let fresh = try? FileHandle(forWritingTo: file) else { return }
                out = fresh
            }
            try? out.write(contentsOf: Data((line + "\n").utf8))
            try? out.synchronize()
            try? out.close()
        }
    }
}
