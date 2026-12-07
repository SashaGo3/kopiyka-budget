import Foundation
import Vision
import AppKit
let path = CommandLine.arguments[1]
func report(_ lines: [String]) {
  if CommandLine.arguments.contains("--lines") { lines.forEach { print("| \($0)") } }
  var p = KPReceiptText.isFiscal(lines) ? KPReceiptText.fiscal(lines: lines) ?? KPReceiptText.heuristic(lines: lines) : KPReceiptText.heuristic(lines: lines)
  p.items = KPReceiptText.fitTotal(KPReceiptText.foldDiscounts(KPReceiptText.reconcile(p.items, lines: lines)), lines: lines, total: p.total)
  p.address = KPReceiptText.address(in: lines)
  let sum = p.items.reduce(0) { $0 + $1.price }
  print("method=\(p.method) merchant=\(p.merchant) total=\(p.total) paid=\(String(describing: p.paid)) currency=\(p.currency ?? "-") date=\(p.date ?? "-")")
  print("address=\(p.address ?? "-")")
  for i in p.items { print("  item: \(i.name) = \(i.price)") }
  print(String(format: "items=%d sum=%.2f", p.items.count, sum))
}
if path.hasSuffix(".txt"), let text = try? String(contentsOfFile: path, encoding: .utf8) { report(text.components(separatedBy: "\n").filter { !$0.isEmpty }); exit(0) }
guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("no image"); exit(1) }
let sem = DispatchSemaphore(value: 0)
Task {
  guard let lines = try? await KPReceiptText.recognize(cg) else { print("no text"); exit(1) }
  report(lines)
  sem.signal()
}
sem.wait()
