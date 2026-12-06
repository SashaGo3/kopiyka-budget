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
check(KPReceiptText.trailingPrice("Gruszki 15.00 D"), 15.0, "a tax letter after a space")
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

func box(_ text: String, x: CGFloat, y: CGFloat, w: CGFloat, h: CGFloat, turn: Int, size: CGSize) -> KPReceiptText.Box {
  let pts = [CGPoint(x: x, y: y + h), CGPoint(x: x + w, y: y + h), CGPoint(x: x, y: y), CGPoint(x: x + w, y: y)].map { p -> CGPoint in
    switch turn {
    case 90: return CGPoint(x: (size.width - p.y) / size.width, y: p.x / size.height)
    case -90: return CGPoint(x: p.y / size.width, y: (size.height - p.x) / size.height)
    default: return CGPoint(x: p.x / size.width, y: p.y / size.height)
    }
  }
  return .init(text: text, topLeft: pts[0], topRight: pts[1], bottomLeft: pts[2], bottomRight: pts[3])
}
let paper: [(String, CGFloat, CGFloat)] = [("PARAGON FISKALNY", 300, 2000), ("Chleb 1*4,50", 100, 1900), ("4,50 C", 700, 1900), ("Mleko 2*3,20", 100, 1850), ("6,40 C", 700, 1850), ("SUMA PLN", 100, 1800), ("10,90", 700, 1800)]
for turn in [0, 90, -90] {
  let size = turn == 0 ? CGSize(width: 1000, height: 2200) : CGSize(width: 2200, height: 1000)
  let rows = KPReceiptText.rows(paper.map { box($0.0, x: $0.1, y: $0.2, w: CGFloat($0.0.count) * 20, h: 30, turn: turn, size: size) }, size: size)
  check(rows, ["PARAGON FISKALNY", "Chleb 1*4,50  4,50 C", "Mleko 2*3,20  6,40 C", "SUMA PLN  10,90"], "a receipt photographed turned \(turn)°")
}

let carrefour = [
  "* CARREFOUR * CH MAGNOLIA", "ul.Legnicka 58, 54-204 Wrocław", "CARREFOUR Polska Sp. z o.o.", "NIP 937-00-08-168", "PARAGON FISKALNY  nr wydr. 466373/1049",
  "C_MC ZURAWINA DO MI  1×7.95=7.95", "_MAJONEZ HELLMANNS  1+12,09= 12,09 B", "B_SYROP LIPTON GREE  1=24, 99= 24,99 B", "C_KUKURYDZA DAWTONA  1*4,75:4,75 C",
  "A_KAWIOR Z ŁOSOSIA  1*84,99= 84,99 A", "Sprzed. opod. PTU A  84,99", "Kwota PTU A 23,00%  15,89", "SUMA PTU  40,61", "SUMA PLN  134,77",
  "OPAKOWANIA ZWROTNE WYDANIA", "KAUCJA DRS  1 * 0,50 0,50", "OPAKOWANIA ZWROTNE SUMA  0,50", "DO ZAPŁATY  135,27", "ROZLICZENIE PŁATNOŚCI", "Płatność  KARTA PŁATNICZA  135,27", "2026-12-05  16:30",
]
let cf = KPReceiptText.fiscal(lines: carrefour)
check(cf?.merchant, "Carrefour Ch Magnolia", "carrefour merchant without stars")
check(cf?.total, 135.27, "carrefour total includes the deposit")
check(cf?.items.map(\.name), ["Mc Zurawina Do Mi", "Majonez Hellmanns", "Syrop Lipton Gree", "Kukurydza Dawtona", "Kawior Z Łososia", "Kaucja Drs"], "tax-class prefixes and quantity noise gone, deposit listed")
check(cf?.items.map(\.price), [7.95, 12.09, 24.99, 4.75, 84.99, 0.5], "carrefour prices")
check(cf?.date, "2026-12-05", "carrefour date")

let zabka = ["Sklep \"ZABKA\" ZE746", "NIP 7543294127", "PARAGON FISKALNY", "NAP. EN. TIG 250ml-A  1szt. x4,20 4,20A", "SPRZEDAZ OPODATKOWANA A  4,20",
  "SUMA PLN  4,20", "OPAKOWANIA ZWROTNE WYDANIA", "KAULJA ZA PUSZKE  1 x0,50 0.50", "OPAKOWANIA ZWROTNE SUMA  0,50", "DO ZAPŁATY  4,70 PLN", "INNA Karta kred.  4,70 PLN"]
let zb = KPReceiptText.fiscal(lines: zabka)
check(zb?.items, [.init(name: "Nap. En. Tig 250ml", price: 4.2), .init(name: "Kaulja Za Puszke", price: 0.5)], "a misread kaucja is still the deposit, and the tax letter leaves the name")
check(zb?.total, 4.7, "zabka total with the deposit")

let ocrWords = ["Lidl sp. z o.o. sp. k.", "PARAG0N FISKALNV", "Bulka kajzerka 3 szt x 0,59 1,77 C", "Maslo extra 1 * 6,99 6,99 C", "STORNO Maslo extra -6,99 C", "Ser gouda 0,312 kg x 29,90 9,33 C", "Promocja -0,50 C", "SUNA PLN 10,60"]
let ow = KPReceiptText.fiscal(lines: ocrWords)
check(KPReceiptText.isFiscal(ocrWords), true, "a misread heading still counts")
check(ow?.total, 10.6, "SUNA PLN read as SUMA PLN")
check(ow?.items.map(\.price), [1.77, 8.83], "storno cancels, promocja discounts, weight multiplies")
check(ow?.merchant, "Lidl", "legal form dropped")

let sponges = ["Rossmann", "PARAGON FISKALNY", "GABKI 3SZT  4,99 B", "PLYN DO NACZYN 1*8,71 8,71 B", "SUMA PLN 13,70"]
check(KPReceiptText.fitTotal(KPReceiptText.fiscal(lines: sponges)!.items, lines: sponges, total: 13.7).map(\.price), [4.99, 8.71], "a pack size is not multiplied when the total says so")

let atb = [
  "ТОВ «АТБ-МАРКЕТ»", "Магазин №1172", "м. Київ, вул. Хрещатик, 22", "ПН 301170423456", "Касир Олена",
  "Хліб «Український» 0,6кг", "24.50 А", "Молоко Яготинське 2,6% 900г", "2.000 х 34.90 = 69.80 А", "4820000123456",
  "Банани вагові", "0.512 кг х 89.90", "46.03 А", "Знижка", "-5.00", "Акцизний податок 5%  1.20", "Пиво Оболонь 0,5л  32.40 Б",
  "СУМА  167.73 ГРН", "ПДВ А 20.00%  22.56", "БЕЗГОТІВКОВА  167.73", "КАРТКА  ****1234", "ЧЕК № 98765", "25.11.2024 14:32:11", "ФІСКАЛЬНИЙ ЧЕК", "ФН ПРРО 4000123456",
]
let a = KPReceiptText.fiscal(lines: atb)
check(KPReceiptText.isFiscal(atb), true, "ukrainian fiscal receipt")
check(a?.currency, "UAH", "atb currency")
check(a?.total, 167.73, "atb total")
check(a?.merchant, "АТБ-МАРКЕТ", "atb merchant from «»")
check(a?.date, "2024-11-25", "atb date")
check(a?.items.map(\.name), ["Хліб «Український» 0,6кг", "Молоко Яготинське 2,6% 900г", "Банани Вагові", "Пиво Оболонь 0,5л"].map { $0 == "Банани Вагові" ? "Банани вагові" : $0 }, "atb names")
check(a?.items.map(\.price), [24.5, 69.8, 41.03, 32.4], "atb prices: quantity lines, weight, discount, excise skipped")

let silpo = [
  "ТОВ \"Сільпо-Фуд\"", "Супермаркет Сільпо", "м.Львів, вул. Городоцька 16", "ІД 40720198",
  "1.000 X 52.99", "Сир Комо Пармезан 200г  52.99 A", "3 X 18.90", "Йогурт Галичина 2,2%  56.70 A", "Пакет-майка  2.49 A",
  "СУМА ЗНИЖКИ  0.00", "СУМА:  112.18", "ПДВ A 20%  18.70", "ЗАОКРУГЛЕННЯ  0.02", "ДО СПЛАТИ  112.20", "ГОТІВКА  200.00", "РЕШТА  87.80", "05.12.26 18:01", "Фіскальний чек  ПРРО",
]
let sl = KPReceiptText.fiscal(lines: silpo)
check(sl?.total, 112.18, "silpo total is the sum before rounding")
check(sl?.items.map(\.price), [52.99, 56.7, 2.49], "silpo prices with the quantity line above")
check(sl?.items.map(\.name), ["Сир Комо Пармезан 200г", "Йогурт Галичина 2,2%", "Пакет-майка"], "silpo names")
check(sl?.merchant, "Сільпо-Фуд", "silpo merchant")
check(sl?.date, "2026-12-05", "two-digit year")

check(KPReceiptText.fiscal(lines: ["Shop", "Chleb 4,50", "TOTAL 4,50"]) == nil, true, "not fiscal")
let podvir = ["УКРАЇНСЬКЕ", "ПОДВІРʼЯ", "Клієнтський рахунок Nº:  212993", "Дата:  22.12.2021", "Назва  Од. вим.  К-сть  Ціна  Сума",
  "Банош Гуцульський пор  2  89,00  178,00", "Бограч  пор  2  109,00 218,00", "Капучіно  пор  1  52,00  52,00", "Узвар 250г  пор  1  28,00", "28,00",
  "Всього  476,00", "Знижка  0,00", "До сплати  476,00", "Оплата  0,00"]
let pv = KPReceiptText.heuristic(lines: podvir)
check(pv.total, 476.0, "restaurant bill total")
check(pv.currency, "UAH", "ukrainian text without a currency is hryvnia")
check(pv.items.map(\.price), [178.0, 218.0, 52.0, 28.0], "всього is a total, not a dish")
check(pv.items.map(\.name), ["Банош Гуцульський", "Бограч", "Капучіно", "Узвар 250г"], "unit and count columns dropped from names")
check(KPReceiptText.numbers("Відкрите: 24.10.2021 14:24"), [], "a date is not a price")


print(failures == 0 ? "OK" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
