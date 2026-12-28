import Foundation
import Capacitor
import UIKit

// Debug aids, the iOS counterpart of each game's Android DeviceStatsPlugin.java: which device this is, its memory, and a
// crash log kept in the app's Documents folder (visible in the Files app in test builds: see scripts/ios-config.mjs).
@objc(DeviceStatsPlugin)
public class DeviceStatsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DeviceStatsPlugin"
    public let jsName = "DeviceStats"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "memory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "log", returnType: CAPPluginReturnPromise)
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
