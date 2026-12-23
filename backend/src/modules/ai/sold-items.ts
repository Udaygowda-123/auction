/**
 * Seeded dataset of SOLD items used for comparable-based price suggestions.
 * These records are illustrative demo data written for this project. They are not
 * real market research and the UI labels them as such.
 */
export const CATEGORIES = [
  "Watches", "Cameras", "Electronics", "Furniture", "Art", "Jewelry",
  "Collectibles", "Fashion", "Musical Instruments", "Books", "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface SoldItem {
  id: string;
  title: string;
  category: Category;
  condition: "new" | "excellent" | "good" | "fair";
  soldPrice: number;
  soldOn: string;
  keywords: string[];
}

export const SOLD_ITEMS: SoldItem[] = [
  { id: "w1", title: "Omega Seamaster 300M automatic, blue dial", category: "Watches", condition: "excellent", soldPrice: 3_400, soldOn: "2026-09-12", keywords: ["omega", "seamaster", "automatic", "diver", "steel"] },
  { id: "w2", title: "Rolex Oyster Perpetual 36mm", category: "Watches", condition: "good", soldPrice: 6_900, soldOn: "2026-08-03", keywords: ["rolex", "oyster", "perpetual", "steel", "automatic"] },
  { id: "w3", title: "Seiko Prospex diver SPB143", category: "Watches", condition: "excellent", soldPrice: 820, soldOn: "2026-10-21", keywords: ["seiko", "prospex", "diver", "automatic"] },
  { id: "w4", title: "Vintage Omega Constellation 1960s gold-capped", category: "Watches", condition: "good", soldPrice: 1_650, soldOn: "2026-07-14", keywords: ["omega", "constellation", "vintage", "gold", "automatic"] },
  { id: "w5", title: "Tudor Black Bay 58", category: "Watches", condition: "excellent", soldPrice: 3_100, soldOn: "2026-11-02", keywords: ["tudor", "black bay", "diver", "automatic"] },
  { id: "w6", title: "Casio G-Shock square, limited edition", category: "Watches", condition: "new", soldPrice: 240, soldOn: "2026-10-05", keywords: ["casio", "g-shock", "digital", "quartz"] },
  { id: "w7", title: "Cartier Tank Solo quartz", category: "Watches", condition: "good", soldPrice: 2_300, soldOn: "2026-06-29", keywords: ["cartier", "tank", "quartz", "dress"] },
  { id: "c1", title: "Leica M6 rangefinder body, black", category: "Cameras", condition: "excellent", soldPrice: 4_200, soldOn: "2026-09-30", keywords: ["leica", "m6", "rangefinder", "film", "35mm"] },
  { id: "c2", title: "Canon AE-1 Program with 50mm f/1.8", category: "Cameras", condition: "good", soldPrice: 310, soldOn: "2026-10-11", keywords: ["canon", "ae-1", "film", "slr", "35mm", "lens"] },
  { id: "c3", title: "Hasselblad 500C/M with 80mm Planar", category: "Cameras", condition: "good", soldPrice: 2_600, soldOn: "2026-08-19", keywords: ["hasselblad", "medium format", "film", "lens"] },
  { id: "c4", title: "Fujifilm X100V silver", category: "Cameras", condition: "excellent", soldPrice: 1_550, soldOn: "2026-11-08", keywords: ["fujifilm", "x100v", "digital", "compact"] },
  { id: "c5", title: "Sony A7 III body", category: "Cameras", condition: "good", soldPrice: 1_150, soldOn: "2026-09-02", keywords: ["sony", "a7", "mirrorless", "digital", "full frame"] },
  { id: "c6", title: "Polaroid SX-70 folding camera", category: "Cameras", condition: "fair", soldPrice: 180, soldOn: "2026-07-27", keywords: ["polaroid", "sx-70", "instant", "vintage"] },
  { id: "c7", title: "Nikon F3 HP body", category: "Cameras", condition: "excellent", soldPrice: 520, soldOn: "2026-10-30", keywords: ["nikon", "f3", "film", "slr", "35mm"] },
  { id: "e1", title: "Apple MacBook Pro 14-inch M3, 16GB", category: "Electronics", condition: "excellent", soldPrice: 1_450, soldOn: "2026-11-15", keywords: ["apple", "macbook", "laptop", "m3"] },
  { id: "e2", title: "Sony WH-1000XM5 headphones", category: "Electronics", condition: "good", soldPrice: 210, soldOn: "2026-10-01", keywords: ["sony", "headphones", "wireless", "noise cancelling"] },
  { id: "e3", title: "Nintendo Switch OLED with dock", category: "Electronics", condition: "excellent", soldPrice: 260, soldOn: "2026-09-22", keywords: ["nintendo", "switch", "console", "gaming"] },
  { id: "e4", title: "Apple iPhone 15 Pro 256GB", category: "Electronics", condition: "good", soldPrice: 720, soldOn: "2026-11-01", keywords: ["apple", "iphone", "phone", "smartphone"] },
  { id: "e5", title: "Bang & Olufsen Beosound A1 speaker", category: "Electronics", condition: "excellent", soldPrice: 190, soldOn: "2026-08-08", keywords: ["bang olufsen", "speaker", "bluetooth", "audio"] },
  { id: "e6", title: "Technics SL-1200MK2 turntable", category: "Electronics", condition: "good", soldPrice: 680, soldOn: "2026-07-18", keywords: ["technics", "turntable", "vinyl", "audio", "dj"] },
  { id: "e7", title: "DJI Mini 4 Pro drone kit", category: "Electronics", condition: "excellent", soldPrice: 640, soldOn: "2026-10-17", keywords: ["dji", "drone", "camera", "aerial"] },
  { id: "f1", title: "Eames-style lounge chair and ottoman, walnut", category: "Furniture", condition: "good", soldPrice: 2_900, soldOn: "2026-09-09", keywords: ["eames", "lounge chair", "walnut", "leather", "mid-century"] },
  { id: "f2", title: "Mid-century teak sideboard", category: "Furniture", condition: "good", soldPrice: 1_250, soldOn: "2026-08-25", keywords: ["teak", "sideboard", "mid-century", "danish", "cabinet"] },
  { id: "f3", title: "Wassily-style chrome and leather chair", category: "Furniture", condition: "excellent", soldPrice: 980, soldOn: "2026-10-14", keywords: ["chrome", "leather", "chair", "bauhaus"] },
  { id: "f4", title: "Danish oak dining table, extendable", category: "Furniture", condition: "good", soldPrice: 1_400, soldOn: "2026-07-05", keywords: ["oak", "dining table", "danish", "extendable"] },
  { id: "f5", title: "Vintage rattan armchair", category: "Furniture", condition: "fair", soldPrice: 260, soldOn: "2026-09-27", keywords: ["rattan", "armchair", "vintage", "boho"] },
  { id: "f6", title: "Industrial steel bookshelf", category: "Furniture", condition: "good", soldPrice: 420, soldOn: "2026-11-11", keywords: ["steel", "bookshelf", "industrial", "shelving"] },
  { id: "a1", title: "Signed abstract oil painting on canvas, 90x120cm", category: "Art", condition: "excellent", soldPrice: 2_200, soldOn: "2026-10-09", keywords: ["oil", "painting", "abstract", "canvas", "signed"] },
  { id: "a2", title: "Limited edition screen print, numbered 45/200", category: "Art", condition: "excellent", soldPrice: 650, soldOn: "2026-09-16", keywords: ["print", "screen print", "limited edition", "numbered"] },
  { id: "a3", title: "Bronze figurative sculpture, 40cm", category: "Art", condition: "good", soldPrice: 1_800, soldOn: "2026-08-12", keywords: ["bronze", "sculpture", "figurative"] },
  { id: "a4", title: "Framed watercolour landscape", category: "Art", condition: "good", soldPrice: 380, soldOn: "2026-07-22", keywords: ["watercolour", "landscape", "framed", "painting"] },
  { id: "a5", title: "Studio pottery vase, signed", category: "Art", condition: "excellent", soldPrice: 290, soldOn: "2026-10-25", keywords: ["pottery", "ceramic", "vase", "studio", "signed"] },
  { id: "j1", title: "18k gold diamond solitaire ring, 0.7ct", category: "Jewelry", condition: "excellent", soldPrice: 3_800, soldOn: "2026-09-05", keywords: ["gold", "diamond", "ring", "solitaire", "18k"] },
  { id: "j2", title: "Sterling silver cuff bracelet", category: "Jewelry", condition: "good", soldPrice: 210, soldOn: "2026-08-30", keywords: ["silver", "bracelet", "cuff", "sterling"] },
  { id: "j3", title: "Freshwater pearl necklace", category: "Jewelry", condition: "excellent", soldPrice: 340, soldOn: "2026-10-19", keywords: ["pearl", "necklace", "freshwater"] },
  { id: "j4", title: "Vintage gold signet ring, 14k", category: "Jewelry", condition: "good", soldPrice: 620, soldOn: "2026-07-11", keywords: ["gold", "signet", "ring", "vintage", "14k"] },
  { id: "j5", title: "Emerald and diamond drop earrings", category: "Jewelry", condition: "excellent", soldPrice: 2_450, soldOn: "2026-11-04", keywords: ["emerald", "diamond", "earrings", "gold"] },
  { id: "k1", title: "Pokemon Base Set Charizard, graded 8", category: "Collectibles", condition: "excellent", soldPrice: 2_700, soldOn: "2026-10-28", keywords: ["pokemon", "charizard", "trading card", "graded"] },
  { id: "k2", title: "LEGO Millennium Falcon UCS 75192, sealed", category: "Collectibles", condition: "new", soldPrice: 780, soldOn: "2026-09-18", keywords: ["lego", "star wars", "millennium falcon", "sealed"] },
  { id: "k3", title: "Vintage Coca-Cola enamel sign", category: "Collectibles", condition: "fair", soldPrice: 450, soldOn: "2026-08-06", keywords: ["coca-cola", "sign", "enamel", "vintage", "advertising"] },
  { id: "k4", title: "Signed baseball, authenticated", category: "Collectibles", condition: "good", soldPrice: 520, soldOn: "2026-07-30", keywords: ["baseball", "signed", "autograph", "sports"] },
  { id: "k5", title: "Hot Wheels Redline collection, 12 cars", category: "Collectibles", condition: "good", soldPrice: 640, soldOn: "2026-10-03", keywords: ["hot wheels", "redline", "die-cast", "toy cars"] },
  { id: "k6", title: "First edition comic, key issue, graded 7.0", category: "Collectibles", condition: "good", soldPrice: 1_350, soldOn: "2026-11-09", keywords: ["comic", "first edition", "graded", "key issue"] },
  { id: "s1", title: "Hermes silk scarf 90cm", category: "Fashion", condition: "excellent", soldPrice: 320, soldOn: "2026-09-24", keywords: ["hermes", "scarf", "silk", "designer"] },
  { id: "s2", title: "Louis Vuitton Speedy 30 monogram", category: "Fashion", condition: "good", soldPrice: 850, soldOn: "2026-08-15", keywords: ["louis vuitton", "handbag", "monogram", "speedy"] },
  { id: "s3", title: "Air Jordan 1 Retro High OG, size 10", category: "Fashion", condition: "new", soldPrice: 290, soldOn: "2026-10-22", keywords: ["nike", "jordan", "sneakers", "shoes"] },
  { id: "s4", title: "Vintage Levi's 501 denim jacket", category: "Fashion", condition: "good", soldPrice: 140, soldOn: "2026-07-08", keywords: ["levis", "denim", "jacket", "vintage"] },
  { id: "s5", title: "Burberry trench coat, classic beige", category: "Fashion", condition: "excellent", soldPrice: 690, soldOn: "2026-11-13", keywords: ["burberry", "trench coat", "outerwear", "designer"] },
  { id: "m1", title: "Fender American Stratocaster, sunburst", category: "Musical Instruments", condition: "excellent", soldPrice: 1_350, soldOn: "2026-09-14", keywords: ["fender", "stratocaster", "electric guitar", "guitar"] },
  { id: "m2", title: "Gibson Les Paul Standard", category: "Musical Instruments", condition: "good", soldPrice: 2_100, soldOn: "2026-08-21", keywords: ["gibson", "les paul", "electric guitar", "guitar"] },
  { id: "m3", title: "Yamaha acoustic upright piano", category: "Musical Instruments", condition: "good", soldPrice: 2_400, soldOn: "2026-10-07", keywords: ["yamaha", "piano", "upright", "acoustic"] },
  { id: "m4", title: "Roland Juno-106 synthesizer", category: "Musical Instruments", condition: "good", soldPrice: 1_700, soldOn: "2026-07-25", keywords: ["roland", "synthesizer", "analog", "keyboard"] },
  { id: "m5", title: "Martin D-28 acoustic guitar", category: "Musical Instruments", condition: "excellent", soldPrice: 2_650, soldOn: "2026-11-06", keywords: ["martin", "acoustic guitar", "guitar", "dreadnought"] },
  { id: "b1", title: "First edition novel, 1960s, dust jacket", category: "Books", condition: "good", soldPrice: 900, soldOn: "2026-09-11", keywords: ["first edition", "novel", "dust jacket", "book"] },
  { id: "b2", title: "Signed hardcover, author inscription", category: "Books", condition: "excellent", soldPrice: 260, soldOn: "2026-10-16", keywords: ["signed", "hardcover", "inscribed", "book"] },
  { id: "b3", title: "Antique leather-bound atlas", category: "Books", condition: "fair", soldPrice: 1_100, soldOn: "2026-08-02", keywords: ["atlas", "antique", "maps", "leather"] },
  { id: "o1", title: "Brass telescope on tripod", category: "Other", condition: "good", soldPrice: 380, soldOn: "2026-09-29", keywords: ["brass", "telescope", "nautical", "tripod"] },
  { id: "o2", title: "Vintage typewriter, working", category: "Other", condition: "good", soldPrice: 240, soldOn: "2026-10-27", keywords: ["typewriter", "vintage", "olivetti"] },
  { id: "o3", title: "Espresso machine, dual boiler", category: "Other", condition: "excellent", soldPrice: 1_150, soldOn: "2026-11-12", keywords: ["espresso", "coffee machine", "kitchen"] },
];
