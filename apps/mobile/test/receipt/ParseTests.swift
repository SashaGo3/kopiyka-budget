import Foundation

var failures = 0
func check<T: Equatable>(_ got: T, _ want: T, _ what: String) {
  if got != want { failures += 1; print("FAIL \(what): got \(got), want \(want)") }
}

let zeto = [
  "ZETO Serwis", "ZETO Serwis", "ul. OLeska 7", "45-052 OpoLe", "NIP: 7453009977", "14-08-2018  H000156",
  "## NIEFISKALNY ##",
  "Ser Żökty 0.500kg 11.90  5.958", "JabŁka 3.000+4.40  13.200", "Gruszki 2.000kg#7.50  15.000",
  "RAZEM:  34.15.", "SP.OP.B: 5.95 PTU 8.002  0.44", "SP.OP.D: 28.20 PTU 5.00%  1.34", "SUMA PTU  1.78",
  "SUMA:  PLN 34.15", "## NIEFISKALNY ##", "F93 #1 .Katarzyna Buczek", "14-08-2018 09:14", "Gotówka:  34.15",
  "DZIĘKUJEMY I ZAPRASZAMY PONOWNIE",
]
let z = KPReceiptText.heuristic(lines: zeto)
check(z.merchant, "ZETO Serwis", "zeto merchant")
check(z.total, 34.15, "zeto total")
check(z.currency, "PLN", "zeto currency")
check(z.date, "2018-08-14", "zeto date")
check(z.items.map(\.price), [5.95, 13.2, 15.0], "zeto line totals, not unit prices")
check(z.items.map(\.name), ["Ser Żökty", "Jabłka", "Gruszki"], "zeto names, l restored")
check(KPReceiptText.address(in: zeto), "ul. Oleska 7, 45-052 Opole", "zeto address")

let fromModel = KPReceiptText.reconcile([.init(name: "Ser żółty", price: 11.9), .init(name: "Jabłka", price: 4.4), .init(name: "Gruszki", price: 15.0)], lines: zeto)
check(fromModel.map(\.price), [5.95, 13.2, 15.0], "reconciled model prices")

let fiscal = [
  "Żabka Polska sp. z o.o.", "ul. Stanisława Matyi 8", "61-586 Poznań", "NIP 972-11-24-438", "2026-11-12  nr wydr.123",
  "PARAGON FISKALNY", "Kanapka z kurczakiem 1szt.*10,99 10,99A", "Woda niegazowana 1 x2,49 2,49B",
  "SPRZEDAŻ OPODATK. A 10,99", "PTU A 23,00% 2,06", "SUMA PTU 2,24", "SUMA PLN 13,48", "Karta 13,48",
]
check(KPReceiptText.isFiscal(fiscal), true, "fiscal detected")
let f = KPReceiptText.fiscal(lines: fiscal)
check(f?.total, 13.48, "fiscal total")
check(f?.items.map(\.price), [10.99, 2.49], "fiscal prices")
check(KPReceiptText.address(in: fiscal), "ul. Stanisława Matyi 8, 61-586 Poznań", "fiscal address")

let zf = KPReceiptText.fiscal(lines: zeto)
check(KPReceiptText.isFiscal(zeto), true, "niefiskalny is the till layout")
check(zf?.total, 34.15, "zeto fiscal total")
check(zf?.items.map(\.price), [5.95, 13.2, 15.0], "zeto fiscal line totals")
check(zf?.items.map(\.name), ["Ser Żökty", "Jabłka", "Gruszki"], "zeto fiscal names")

let herbal = [
  "Centrum Zielarsko-Medyczne", "Henryka Cromala", "Waryńskiego 4", "58-400 Kamienna Góra", "NIP: 6141328303", "nr dok.000006758",
  "PARAGON FISKALNY", "RATCWNIK - BALSAM DO SKORY | PIĘT | STOP", "1 SZT * 25,82 = 25,82 A", "Sp.op.A  25,82", "PTU A=23,00%  4,83",
  "SUMA PTU  4,83", "SUMA PLN  25,82", "ROZLICZENTE PERINOSCI", "ZAPŁACONO GOTOWKA PLN  25,82", "00002/0364 #01/KTEROWNIK 12.04.2025 10:39",
]
let h = KPReceiptText.fiscal(lines: herbal)
check(h?.total, 25.82, "herbal total")
check(h?.items, [.init(name: "Ratcwnik - Balsam Do Skory I Pięt I Stop", price: 25.82)], "herbal item from two rows")
check(h?.merchant, "Centrum Zielarsko-Medyczne", "herbal merchant")
check(h?.date, "2025-04-12", "herbal date")
check(KPReceiptText.address(in: herbal), "Waryńskiego 4, 58-400 Kamienna Góra", "street without ul.")

let herbalPhone = [
  "Centrum Zielarsko-Medyczne", "Henryka Gromala", "Harynskiego 4", "58-400 Kamienna Gora", "NIP: 6141328303", "nr dok.000006758",
  "PARAGON FISKALNY", "RATCANIK - BALSAM DO SKORY I PIĘT I STOP", "1SZI*25,82 : 25,82月", "Sp.op.A  25,82", "PTU A=23,000%  4,83",
  "SUMA PTU  4,83", "SUMA PLN  25,82", "ROZL ICZENIE PŁAINOSCI", "ZAPŁACONO GOTOMKA PLN  25,82",
]
check(KPReceiptText.fiscal(lines: herbalPhone)?.items, [.init(name: "Ratcanik - Balsam Do Skory I Pięt I Stop", price: 25.82)], "herbal as the phone read it")
check(KPReceiptText.trailingPrice("1SZI*25,82 : 25,82月"), 25.82, "any letter after the price")

let novitus = ["NOVITUS", "COMP SA ODDZIAL NOMY SACZ", "NOVITUS - CENTRUM TECHNOLOGTI SPRZEDAZY", "UL. NAHOJOWSKA 118, 33-300 NOMY SĄCZ",
  "NIP: 000-000-00-00", "27-07-2021 12:57  W000037", "PARAGON FISKALNY", "Ketchup 1.0%4.02  4.02A", "Pomidory 2.0*6.23  12.46A",
  "Sok winogronowy 1.0k3.45  3. 45A", "SP.OP.A: 19.93 PTU 232  3.73", "SuMa PTU:  3.73", "SUMA PLN  19.93"]
check(KPReceiptText.fiscal(lines: novitus)?.items, [.init(name: "Ketchup", price: 4.02), .init(name: "Pomidory", price: 12.46), .init(name: "Sok winogronowy", price: 3.45)], "novitus items")
check(KPReceiptText.lineTotal("Ketchup 1.0%4.02  4.02A"), nil, "a price's cents are not a quantity")
check(KPReceiptText.lineTotal("Ser 0.500kg*11.90"), 5.95, "a weighed line still multiplies")

let promes = [
  "PROMES S.C.", "ul. Bartnicza 13", "43-300 Bielsko-BiaŁa", "NIP: 5472143206  #000135", "## NIEFISKALNY ##",
  "paluszki 1*31.21  31.21D", "Sprzedaz opodatkowana D:  31.21", "Kwota PTU D 0%  0.00", "SUMA PTU  0.00",
  "SUMA:  PLN 31.21", "DO ZAPŁATY:  31.21", "ROZLICZENIE PŁATNOŚCI", "Gotówka:  31.21", "## NIEFISKALNY ##", "F15 # KO  19-01-2020 11:40",
]
let pr = KPReceiptText.fiscal(lines: promes)
check(pr?.total, 31.21, "promes total")
check(pr?.paid, nil, "promes paid equals total")
check(pr?.items, [.init(name: "Paluszki", price: 31.21)], "promes item")

let woda = ["E-PARAGON", "nr dok. 000000146", "PARAGON FISKALNY", "WODA  1 * 3,00 = 3,00 Å", "Sp. op.A  3,00", "PTU A=23,00%  0,56",
            "SUMA PTU  0,56", "SUMA PLN  3,00", "ROZLICZENIE PLATNOSCI", "ZAPLACONO GOTÓWKA PLN  3,00"]
let w = KPReceiptText.fiscal(lines: woda)
check(w?.total, 3.0, "woda total")
check(w?.items, [.init(name: "Woda", price: 3.0)], "woda item")
check(w?.merchant, "Receipt", "a watermark is not a shop")

check(KPReceiptText.address(in: ["АТБ-маркет", "вул.Хрещатик 22", "01001 Київ", "ПН 123456789012", "Хліб 24,50"]), "вул. Хрещатик 22, 01001 Київ", "ukrainian address")
check(KPReceiptText.address(in: ["Shop", "Kasa 3", "Chleb 4,50"]), nil, "no address")

check(KPReceiptText.trailingPrice("Ser 0.500kg 11.90  5.958"), 5.95, "tax letter read as a digit")
check(KPReceiptText.trailingPrice("Gruszki 15.00 D"), nil, "letter apart from the price is not part of it")
check(KPReceiptText.trailingPrice("Woda 2,49B"), 2.49, "tax letter")
check(KPReceiptText.lineTotal("Jabłka 3.000*4.40"), 13.2, "quantity × price")
check(KPReceiptText.lineTotal("Ser 0.500kg 11.90"), 5.95, "kg, space for ×")
check(KPReceiptText.lineTotal("Mleko 2 x 3,49"), 6.98, "count x price")
check(KPReceiptText.lineTotal("Chleb 4,50"), nil, "no quantity")
check(KPReceiptText.lineTotal("1  ACTIMEL FRESA X14   6,49"), nil, "a pack size glued to a letter is not a quantity")
check(KPReceiptText.lineTotal("1  FUNDA PLA.C/M 43X   11,80"), nil, "a line with its own quantity column has no second one")
check(KPReceiptText.lineTotal("ACTIMEL FRESA X14 6,49"), nil, "X14 is a name, not 14 ×")
check(KPReceiptText.fixCase("OpoLe"), "Opole", "L inside a word")
check(KPReceiptText.fixCase("McDonald"), "McDonald", "real capitals stay")
check(KPReceiptText.fixCase("ŁÓDŹ"), "ŁÓDŹ", "all caps stay")

let ikea = [
  "IKEA RETAIL SP. Z.O.O.", "UL. CZEKOLADOWA 5A", "BIELANY WROCŁAWSKIE", "55-040 KOBIERZYCE", "BDO 000087551",
  "NIP 5270103385", "nr:475762", "PARAGON FISKALNY",
  "70588704 KAFFEREP wilg ciast", "1 x16,00 16,00C",
  "70644291 VINTERSAGA żelk 200", "2 x15,00 30,00A",
  "OPUST Druga sztuka -50% -7,50A",
  "20374927 KAFFEREP cias. imb.", "1 x22,00 22,00C",
  "SPRZEDAŻ OPODATKOWANA A 22,50", "SPRZEDAŻ OPODATKOWANA C 38,00", "PTU A 23% 4,21", "PTU C 5% 1,81", "SUMA PTU 6,02",
  "SUMA PLN 60,50", "ROZLICZENIE PŁATNOŚCI", "KARTA VISA 60,50 PLN",
]
let ik = KPReceiptText.fiscal(lines: ikea)
check(ik?.total, 60.5, "ikea total")
check(ik?.items.map(\.price), [16.0, 22.5, 22.0], "a discount line lowers the item above it")
check(ik?.items.map(\.name), ["KAFFEREP wilg ciast", "VINTERSAGA żelk 200", "KAFFEREP cias. imb."], "article numbers dropped")
let ikSplit = ikea.flatMap { $0.hasPrefix("OPUST") ? ["OPUST Druga sztuka -50%", "-7,50A"] : [$0] }
check(KPReceiptText.fiscal(lines: ikSplit)?.items.map(\.price), [16.0, 22.5, 22.0], "discount amount on its own line")
check(KPReceiptText.heuristic(lines: ikea).items.contains { $0.name.lowercased().contains("opust") }, false, "heuristic skips the discount")

check(KPReceiptText.heuristic(lines: ikea).items.map(\.price).contains(7.5), false, "heuristic does not list the discount")
check(KPReceiptText.foldDiscounts([.init(name: "Vintersaga", price: 30), .init(name: "OPUST Druga sztuka -50%", price: 7.5), .init(name: "Kafferep", price: 22)]).map(\.price), [22.5, 22.0], "model's discount folded into the item above")
let biedronka = ["Jeronimo Martins", "PARAGON FISKALNY", "Masło 1 x7,99 7,99C", "Rabat -2,00C", "Chleb 1 x4,50 4,50C", "SPRZEDAŻ OPODATKOWANA C 10,49", "SUMA PLN 10,49"]
check(KPReceiptText.fiscal(lines: biedronka)?.items.map(\.price), [5.99, 4.5], "rabat no longer ends the item list")

let ikeaPhone = [
  "IKEA RETAIL SP, Z,0.0.", "UL. CZEKOLADOWA 5A", "NIP 5270103385  nr : 475762", "PARAGON  FISKALNY",
  "70588704 KAFFEREP wilg ciast  1 ×16,00 16,00C",
  "70644291 VINTERSAGA żelk 200  2 x15,00 30,00A  -7,50A",
  "OPUST Druga sztuka -50%",
  "20374927 KAFFEREP cias. imb.  1 x22,00 22,00C",
  "SPRZEDAŻ OPODATKOWANA A  22,50", "SUMA PTU  6,02", "SUMA PLN  60,50",
]
check(KPReceiptText.isFiscal(ikeaPhone), true, "double space in the heading")
check(KPReceiptText.fiscal(lines: ikeaPhone)?.items.map(\.price), [16.0, 22.5, 22.0], "item and its discount on one line")
check(KPReceiptText.fiscal(lines: ikeaPhone)?.items.map(\.name), ["KAFFEREP wilg ciast", "VINTERSAGA żelk 200", "KAFFEREP cias. imb."], "names of glued lines")
check(KPReceiptText.heuristic(lines: ikeaPhone).items.map(\.price), [16.0, 22.5, 22.0], "heuristic: item and its discount on one line")
check(KPReceiptText.heuristic(lines: ikeaPhone).items.map(\.name), ["KAFFEREP wilg ciast", "VINTERSAGA żelk 200", "KAFFEREP cias. imb."], "heuristic names without the quantity")

check(KPReceiptText.fiscal(lines: ikeaPhone + ["ROZLICZENIE PŁATNOŚCI  00,50 PLN"])?.paid, nil, "paid below the total is a misread")

let deposit = ikeaPhone + ["OPAKOWANIA ZWROTNE WYDANIA", "KAUCJA ORS  1 * 0,50 0,ş", "OPKOVANTA ZUROTNE, SUMA  60.98", "ZAPŁATY", "ROZLICZENIE PŁATNOSCI", "KARTAPŁATNI", "Platnosć  61,00"]
check(KPReceiptText.fiscal(lines: deposit)?.total, 61.0, "a bottle deposit after SUMA is part of what was paid")
check(KPReceiptText.fiscal(lines: deposit)?.paid, nil, "the misread payment sum is not offered once the total is right")
check(KPReceiptText.fiscal(lines: ikeaPhone + ["Platnosć  61,00"])?.total, 60.5, "without a deposit the payment line does not move the total")

let lidl = ["LIDL", "Rua Augusta 10, Lisboa", "Pasta 500g  0.99", "Eggs 10  2.79", "Olive oil  6.99", "TOTAL EUR  10.77"]
check(KPReceiptText.reconcile([.init(name: "Pasta 500g", price: 0.99), .init(name: "Eggs 10", price: 2.79), .init(name: "Olive oil", price: 6.99)], lines: lidl).map(\.price), [0.99, 2.79, 6.99], "a weight or a pack size in the name is not a quantity")

print(failures == 0 ? "OK" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
