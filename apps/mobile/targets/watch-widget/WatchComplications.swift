import AppIntents
import SwiftUI
import WidgetKit

@main
struct KopiykaWatchWidgetBundle: WidgetBundle {
  var body: some Widget {
    AddExpenseComplication()
    AddExpenseControl()
  }
}

struct AddExpenseControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "dev.kopiyka.watch.add.control") {
      ControlWidgetButton(action: OpenQuickAddIntent()) {
        Label(L10n.Complication.label, systemImage: "plus.circle.fill")
      }
    }
    .displayName(LocalizedStringResource("native.complication.name"))
    .description(LocalizedStringResource("native.complication.description"))
  }
}

struct OpenQuickAddIntent: AppIntent {
  static let title: LocalizedStringResource = "native.watch.intent.title"
  static let isDiscoverable = false
  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(KP.url("watch/add")))
  }
}

struct AddEntry: TimelineEntry { let date: Date }

struct AddProvider: TimelineProvider {
  func placeholder(in context: Context) -> AddEntry { AddEntry(date: .now) }
  func getSnapshot(in context: Context, completion: @escaping (AddEntry) -> Void) { completion(AddEntry(date: .now)) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<AddEntry>) -> Void) {
    completion(Timeline(entries: [AddEntry(date: .now)], policy: .never))
  }
}

struct AddExpenseComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "dev.kopiyka.watch.add", provider: AddProvider()) { _ in
      AddExpenseView()
        .containerBackground(for: .widget) { Color.clear }
        .widgetURL(KP.url("watch/add"))
    }
    .configurationDisplayName(LocalizedStringKey("native.complication.name"))
    .description(LocalizedStringKey("native.complication.description"))
    .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline])
  }
}

struct AddExpenseView: View {
  @Environment(\.widgetFamily) var family

  private func kay(_ size: CGFloat) -> some View {
    Image("Kay").resizable().renderingMode(.template).aspectRatio(contentMode: .fit).frame(height: size)
  }

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        kay(30)
      }
      .widgetAccentable()
      .accessibilityLabel(L10n.Complication.a11y)
    case .accessoryCorner:
      kay(28)
        .widgetAccentable()
        .accessibilityLabel(L10n.Complication.a11y)
    case .accessoryInline:
      Label { Text(L10n.Complication.label) } icon: { kay(16) }
        .accessibilityLabel(L10n.Complication.a11y)
    default:
      HStack(spacing: 8) {
        kay(34).widgetAccentable()
        Text(L10n.Complication.label).font(.headline)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(L10n.Complication.a11y)
    }
  }
}
