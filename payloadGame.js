// Diamond casino — frontend se bet lagane ka payload, casinoType ke hisaab se.
// Sirf reference ke liye hai (frontend developer ke liye), code me kahin require nahi hoti.
//
// API     : POST /v1/casino/casinoBetPlace   (Authorization: Bearer <client token>)
// Live data: har casino ka cacheURL (…/v2/api/casinoData?casinoType=<casinoType>)
//
// Sab games ke common rule:
//   roundId : live data ka chalu round. Purana round bheja to "Odds are expired please do bet again".
//   sid     : live data ke selection ki sid.
//   rate    : wahi rate jo live data me us selection pe abhi dikh raha hai. Alag hua to bet reject.
//   amount  : casino ke minStake aur maxStake ke beech.
//   eventId : casino ki eventId.
//   Selection band ho (gstatus SUSPENDED / 0, ya rate 0) to bet reject hoti hai.

module.exports = {
  // ───────────────────────── Lucky 15 ─────────────────────────
  // Live data: data.data.sub[]  (sid 1-6: 0 Runs, 1 Runs, 2 Runs, 4 Runs, 6 Runs, Wicket), round = data.data.mid
  // Sirf back bet. Result: jis selection ki sid result ke "win" ke barabar hai wo jeetta hai.
  lucky15: {
    payload: {
      roundId: "161261123161739", // data.data.mid
      sid: "1",                   // sub[].sid
      rate: "4.21",               // sub[].b
      amount: 100,
      casinoType: "lucky15",
      eventId: "3074",
      betFor: "runs",             // hamesha "runs"
    },
  },

  // ───────────────────────── Instant Teenpatti ─────────────────────────
  // Live data: data.data.sub[]  (sid 1: Player A, sid 2: Player B), round = data.data.mid
  // Back aur lay dono. Tie pe paisa wapas.
  teen3: {
    payload: {
      roundId: "150261123164901", // data.data.mid
      sid: "1",                   // sub[].sid
      rate: "1.66",               // back: sub[].b   |  lay: sub[].l
      amount: 100,
      casinoType: "teen3",
      eventId: "3084",
      betFor: "teen3",            // hamesha "teen3"
      isLay: false,               // boolean — false: back, true: lay
    },
  },

  // ───────────────────────── Cricket Match 20-20 ─────────────────────────
  // Live data: data.data.t2[]  (sid 1-9: "Run 2" … "Run 10"), round = data.data.t1[0].mid
  // Back aur lay dono. Har "Run N" alag market hai.
  // Result: Team B ko 12 run chahiye — "Run N" ki back tab jeetti hai jab N + card ke run >= 12.
  cmatch20: {
    payload: {
      roundId: "125261123165434", // t1[0].mid
      sid: "1",                   // t2[].sid
      rate: "9.5",                // back: t2[].b1   |  lay: t2[].l1
      amount: 100,
      casinoType: "cmatch20",     // "card32-a" NAHI
      eventId: "3045",
      betFor: "Run 2",            // us selection ka exact nat (t2[].nat) — alag hua to bet reject
      isLay: false,               // boolean — false: back, true: lay
    },
  },

  // ───────────────────────── 3 Cards Judgement ─────────────────────────
  // Live data: data.data.t2[]  (sid 1: Yes, sid 2: No), round = data.data.t1[0].mid
  // User 3 card chunta hai. Yes: un 3 me se kam se kam 1 nikle to jeet. No: ek bhi na nikle to jeet.
  // Lay nahi hota — isLay bhejne ki zaroorat nahi (bheja to ignore hota hai).
  "3cardj": {
    payload: {
      roundId: "128261123170258", // t1[0].mid
      sid: "1",                   // 1: Yes, 2: No
      rate: "1.78",               // t2[].rate
      amount: 100,
      casinoType: "3cardj",
      eventId: "3039",
      betFor: "Q,J,10",           // chune hue 3 ALAG card, comma se: A,2,3,4,5,6,7,8,9,10,J,Q,K
    },
  },

  // ───────────────────────── Beach Roulette ─────────────────────────
  // Live data: data.data.sub[]  (146 selection), round = data.data.mid
  //   i : selection ki id   -> payload ka sid
  //   n : number / naam      -> payload ka betFor   ("6", "0,1", "1,2,3", "1,2,4,5", "1st 12", "1st Column", "1 to 18", "Red", "Odd" …)
  //   b : rate               -> payload ka rate     (36 seedha number, 18 do number, 12 teen, 9 chaar, 3 dozen/column, 2 red/black/odd/even/1-18/19-36)
  //   s : 1 = bet khuli, 0 = band (band pe bet reject)
  // Back aur lay dono (lay rate sub[].l, khule round me). Har chip alag bet hai.
  // Result: 0 se 36 ka number. 0 aaye to dozen / column / red / black / odd / even / 1-18 / 19-36 sab haarte hain.
  roulette12: {
    payload: {
      roundId: "175261123172920", // data.data.mid
      sid: "7",                   // sub[].i
      rate: "36",                 // sub[].b
      amount: 100,
      casinoType: "roulette12",
      eventId: "3092",
      betFor: "6",                // sub[].n — exact wahi, alag hua to bet reject
      isLay: false,
    },
  },

  // ───────────────────────── subtype wale Teenpatti / AAA casino ─────────────────────────
  // In saaton ka payload ek jaisa hai. Live data: data.data.sub[], round = data.data.mid.
  //   roundId = data.data.mid, sid = sub[].sid, rate = sub[].b (lay: sub[].l, jahan l > 0 ho),
  //   betFor  = us selection ka sub[].subtype  (naam NAHI — galat hua to "Invalid betFor for this selection")
  //
  //   casinoType  eventId  market (subtype)
  //   teen33      3068     Player A / Player B (teen33) — tie pe paisa wapas
  //   teen41      3069     Player A / Player B (teen41, back + lay), Player B Under 21 / Over 21 (uo) — theek 21 pe dono haarte hain
  //   teen42      3070     Player A / Player B (teen42, back + lay), Player B Under 21 / Over 21 (uo)
  //   aaa2        3075     Amar / Akbar / Anthony (aaa, back + lay); Even, Odd, Red, Black, Card A..K, Under 7, Over 7 (aaafancy)
  //                        card 7 pe Under 7 / Over 7 ki aadhi rakam jati hai
  //   teenmuf     3066     Player A / B (teenmuf), Top 9 A / B (top9), M Baccarat A / B (mbacc)
  //                        Top 9 ka payout result se: sabse bada card 9 -> 3 guna, 8 -> 4, 7 -> 5, 6 -> 8, 5 -> 30 (rate 2 sirf dikhane ko)
  //   teen20b     3063     Player (Player1), Pair Plus (Pair1), 3 Baccarat (Bacc1), Black / Red A, B (RedBlack1), Total (Total1)
  //   teen20c     3067     Player (Player), Pair Plus (Pair), 3 Baccarat (Khal), Black / Red A, B (RedBlack), Total (Total)
  //                        Pair Plus ka payout result se: Pair 1 guna, Flush 4, Straight 6, Trio 30, Straight Flush 40
  //                        Total barabar ho to aadhi rakam wapas
  teen20b: {
    payload: {
      roundId: "140261123202838", // data.data.mid
      sid: "3",                   // Pair Plus A
      rate: "2",                  // sub[].b
      amount: 100,
      casinoType: "teen20b",
      eventId: "3063",
      betFor: "Pair1",            // sub[].subtype
      isLay: false,
    },
  },
  aaa2: {
    payload: {
      roundId: "149261123203127", // data.data.mid
      sid: "2",                   // Akbar
      rate: "3.35",               // lay: sub[].l
      amount: 100,
      casinoType: "aaa2",
      eventId: "3075",
      betFor: "aaa",              // sub[].subtype ("aaafancy" for Even / Odd / Red / Black / Card / Under 7 / Over 7)
      isLay: true,
    },
  },

  // ───────────────────────── Teenpatti Open ─────────────────────────
  // Live data: data.data.t2[] (28 selection: nation, sid, rate, gstatus "1" = khula), round = data.data.t1[0].mid
  // 8 player dealer ke khilaf. Sirf back bet (isLay bheja to bhi ignore hota hai).
  //   sid 1-8   "Player n"     — player ka haath dealer se bada ho to jeet (result ke win me n aata hai)
  //   sid 9-16  "Pair plus n"  — payout result se: Pair 1 guna, Flush 4, Straight 6, Trio 30, Straight Flush 40
  //   sid 17-28 "Total n", "Any Colour / Straight / Trio / Straight Flush" — abhi BAND hain, bet reject hoti hai
  // betFor me us selection ka exact nation bhejo.
  teen8: {
    payload: {
      roundId: "103261123204325", // t1[0].mid
      sid: "3",                   // t2[].sid
      rate: "1.98",               // t2[].rate
      amount: 100,
      casinoType: "teen8",
      eventId: "3049",
      betFor: "Player 3",         // t2[].nation
      isLay: false,
    },
  },

  // ───────────────────────── Teenpatti Joker 20-20 ─────────────────────────
  // Live data: data.data.sub[] (10 selection), round = data.data.mid. Sirf back bet.
  // betFor me market ka naam bhejo (feed me saare Joker selection ka subtype ek hi hai, isliye subtype nahi):
  //   sid 1-2  Player A / Player B                   -> "winner"
  //   sid 3-4  Joker Even / Joker Odd                -> "oddEven"
  //   sid 5-6  Joker Red / Joker Black               -> "color"
  //   sid 7-10 Joker Spade / Heart / Diamond / Club  -> "suit"
  // Selection us market ka na ho to bet reject hoti hai.
  // Result: rdesc "Player B#Even#Black#Club" = jeetne wala player # joker card Even/Odd # Red/Black # suit.
  joker20: {
    payload: {
      roundId: "169261123192828", // data.data.mid
      sid: "5",                   // Joker Red
      rate: "1.95",               // sub[].b
      amount: 100,
      casinoType: "joker20",
      eventId: "3083",
      betFor: "color",            // market ka naam
      isLay: false,
    },
  },

  // ───────────────────────── Unlimited Joker Oneday / Unlimited Joker 20-20 ─────────────────────────
  // Live data: data.data.sub[] (2 selection: sid 14 Player A, sid 140 Player B), round = data.data.mid
  // joker1 (Oneday): back aur lay dono, rate round ke dauraan badalte hain. joker120 (20-20): sirf back, ek round me ek hi bet.
  // Result: rdesc me jeetne wala player ("Player A" / "Player B").
  // jokerCard: user ka chuna hua joker (A,2..10,J,Q,K), na chuna ho to "". Sirf tab bhejo jab table pe koi card
  // na khula ho (warna bet reject). Joker chuna ho to result me us rank ka card dono haath me koi bhi card ban sakta hai.
  // betFor hamesha selection ka subtype ("jokerno").
  joker1: {
    payload: {
      roundId: "168261123192705", // data.data.mid
      sid: "14",                  // 14: Player A, 140: Player B
      rate: "2.07",               // back: sub[].b   |  lay: sub[].l
      amount: 100,
      casinoType: "joker1",
      eventId: "3088",
      betFor: "jokerno",          // sub[].subtype
      isLay: false,
    },
  },
  joker120: {
    payload: {
      roundId: "170261123192732", // data.data.mid
      sid: "140",                 // 14: Player A, 140: Player B
      rate: "1.98",               // sub[].b
      amount: 100,
      casinoType: "joker120",
      eventId: "3089",
      betFor: "jokerno",          // sub[].subtype
      isLay: false,
      jokerCard: "",              // chuna hua joker, na chuna ho to khaali
    },
  },

  // ───────────────────────── Unique Teenpatti ─────────────────────────
  // Live data: data.data.sub[0] (ek hi selection: b = rate, gstatus), round = data.data.mid,
  // data.data.card = table ke 6 card ("1" = abhi band / ulta). Bet sirf tab jab gstatus OPEN ho (card ulte hote hain).
  // User 6 me se koi 3 jagah chunta hai; wo 3 card uske, baaki 3 saamne wale ke. Teenpatti ke rule se bada haath jeetta hai.
  // Haath ka darja: Pure Sequence > Trail > Sequence > Color > Pair > High Card. Dono haath barabar hon to paisa wapas. Sirf back bet.
  teenunique: {
    payload: {
      roundId: "172261123191257", // data.data.mid
      sid: "1",                   // hamesha "1"
      rate: "1.98",               // sub[0].b
      amount: 100,
      casinoType: "teenunique",
      eventId: "3096",
      betFor: "1,3,5",            // chuni hui 3 ALAG jagah (1 se 6), comma se
      isLay: false,
    },
  },

  // ───────────────────────── Teenpatti Poison (One Day / 20-20) ─────────────────────────
  // Live data: data.data.sub[] (10 selection), round = data.data.mid
  // betFor me us selection ka subtype (sub[].subtype) bhejo — nat NAHI:
  //   sid 1-2  Player A / Player B                          -> "poison"    (poison20 me "poison20")
  //   sid 3-4  Poison Even / Poison Odd                     -> "poisono"   ("poison20o")
  //   sid 5-6  Poison Red / Poison Black                    -> "poisonr"   ("poison20r")
  //   sid 7-10 Poison Spade / Heart / Diamond / Club        -> "poisonc"   ("poison20c")
  // Lay tabhi jab sub[].l > 0 ho (isLay true, rate = sub[].l).
  // Result: rdesc "Player A#Even#Red#Heart" = jeetne wala player # poison card Even/Odd # Red/Black # suit.
  poison: {
    payload: {
      roundId: "174261123190150", // data.data.mid
      sid: "1",                   // sub[].sid
      rate: "1.98",               // back: sub[].b   |  lay: sub[].l
      amount: 100,
      casinoType: "poison",
      eventId: "3097",
      betFor: "poison",           // sub[].subtype
      isLay: false,
    },
  },
  poison20: {
    payload: {
      roundId: "171261123190213", // data.data.mid
      sid: "8",                   // Poison Heart
      rate: "3.75",               // sub[].b
      amount: 100,
      casinoType: "poison20",
      eventId: "3098",
      betFor: "poison20c",        // sub[].subtype
      isLay: false,
    },
  },

  // ───────────────────────── VIP Roulette ─────────────────────────
  // Bilkul Beach Roulette (roulette12) jaisa: wahi 146 selection, wahi rate, wahi rule.
  // roulette11 aur roulette12 dono me LAY bhi hai: khule round me sub[].l me lay rate aata hai
  // (36 -> 40, 18 -> 20.5, 12 -> 14, 9 -> 10.75, 3 -> 4.25, 2 -> 3.1). Lay bet: isLay true, rate = sub[].l.
  // Lay jeetti hai jab us selection ka number NA aaye.
  roulette11: {
    payload: {
      roundId: "173261123185550", // data.data.mid
      sid: "7",                   // sub[].i
      rate: "36",                 // back: sub[].b   |  lay: sub[].l
      amount: 100,
      casinoType: "roulette11",
      eventId: "3076",
      betFor: "6",                // sub[].n — exact wahi
      isLay: false,               // boolean — false: back, true: lay
    },
  },

  // ───────────────────────── Roulette 13 ─────────────────────────
  // Bilkul Beach Roulette (roulette12) jaisa: wahi 146 selection, wahi rate, wahi rule. Sirf casinoType aur eventId alag,
  // aur isme lay NAHI hai (lay rate 0 aata hai, lay bet reject hoti hai).
  roulette13: {
    payload: {
      roundId: "176261123184900", // data.data.mid
      sid: "7",                   // sub[].i
      rate: "36",                 // sub[].b
      amount: 100,
      casinoType: "roulette13",
      eventId: "3079",
      betFor: "6",                // sub[].n — exact wahi
      isLay: false,
    },
  },

  // ───────────────────────── Doli Dana ─────────────────────────
  // Live data: data.data.sub[]  (25 selection). Sirf back bet.
  // Do tarah ke market hain, aur dono ka round (mid) ALAG hota hai:
  //   main  (sid 1, 2: Player A / Player B)  — sub[].mid = poore round ka mid, jaise "193261123172100"
  //   fancy (sid 3-25)                        — sub[].mid = us roll ka mid,     jaise "193261123172100001"
  // roundId me us selection ka apna sub[].mid bhejo. (Fancy me round ka mid bhi chal jata hai,
  // bet phir bhi chalu roll pe hi lagti hai.)
  // betFor me us selection ka subtype (sub[].subtype) bhejo — nat NAHI:
  //   sid 1-2   Player A / Player B        -> "main"
  //   sid 3     Any Pair                   -> "anypair"
  //   sid 4-9   1-1 Pair … 6-6 Pair        -> "sumpair"
  //   sid 10-20 Sum Total 2 … Sum Total 12 -> "sumtotal"
  //   sid 21-22 Odd / Even                 -> "oddeven"
  //   sid 23-25 Lucky 7 / Greater than 7 / Less than 7 -> "lucky7"
  dolidana: {
    payload: {
      roundId: "193261123172100001", // us selection ka sub[].mid
      sid: "3",                      // sub[].sid
      rate: "5.75",                  // sub[].b
      amount: 100,
      casinoType: "dolidana",
      eventId: "3091",
      betFor: "anypair",             // sub[].subtype
      isLay: false,
    },
    // Player A / Player B ka example
    mainPayload: {
      roundId: "193261123172100",    // sub[].mid (poore round ka)
      sid: "1",
      rate: "1.97",
      amount: 100,
      casinoType: "dolidana",
      eventId: "3091",
      betFor: "main",
      isLay: false,
    },
  },
};

// Rule file wale casino (Services/DiamondCasino/casinoRules/<casinoType>.js) ka payload aur notes seedhe unki file se
for (const rule of require("./Services/DiamondCasino/casinoRules").all()) {
  if (rule.payload) module.exports[rule.casinoType] = { payload: rule.payload, notes: rule.notes || [] };
}
