"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Lang } from "./types";

const LANG_KEY = "gonaki.lang";

/** Interface text in English and Hausa. The Hausa is a draft for a native speaker to review. */
const STRINGS = {
  tagline: ["How is your farm today? Pay only for the scans you need.", "Yaya gonarka take yau? Ka biya kuɗin binciken da kake bukata kawai."],
  chooseLanguage: ["Choose your language", "Zaɓi harshe"],
  bothLanguages: ["Reports come in both. You can switch later.", "Rahotanni suna zuwa da harsunan biyu. Za ka iya canzawa daga baya."],
  phone: ["Phone number", "Lambar waya"],
  codeSent: ["We'll text you a code to sign in.", "Za mu aiko maka da lambar sirri ta SMS."],
  code: ["Code", "Lambar sirri"],
  demoCode: ["Your demo code:", "Gwaji: lambarka ita ce"],
  continue: ["Continue", "Ci gaba"],
  signIn: ["Sign in", "Shiga"],
  caretakerInvite: ["Got an invite to look after a farm? Open the link on this phone.", "Kai mai kula da gona ne da gayyata? Buɗe hanyar a wannan wayar."],
  myFields: ["My fields", "Gonakina"],
  hello: ["Hello", "Sannu"],
  goodMorning: ["Good morning", "Ina kwana"],
  goodAfternoon: ["Good afternoon", "Barka da rana"],
  goodEvening: ["Good evening", "Barka da yamma"],
  farmToday: ["How is your farm today?", "Yaya gonarka take yau?"],
  addField: ["Add a field", "Ƙara gona"],
  fields: ["Fields", "Gonaki"],
  map: ["Map", "Taswira"],
  alerts: ["Alerts", "Faɗakarwa"],
  wallet: ["Wallet", "Walat"],
  adminView: ["Admin", "Gudanarwa"],
  back: ["Back", "Koma baya"],
  week: ["week", "mako"],
  lastScan: ["Last scan", "Bincike na ƙarshe"],
  noScanYet: ["No scan yet", "Ba a yi bincike ba tukuna"],
  healthy: ["Doing well", "Lafiya, yana tafiya daidai"],
  weakening: ["Getting weaker", "Yana raguwa"],
  stressed: ["Struggling", "Yana cikin matsala"],
  outOfSeason: ["Out of season", "Ba lokacin noma ba"],
  noData: ["No clear picture", "Babu hoto mai kyau"],
  newScan: ["New scan", "Sabon bincike"],
  clearImageFrom: ["Clear picture from {d}", "Akwai hoto mai kyau daga {d}"],
  cloudOver: ["{p}% of your field under cloud", "Gajimare {p}% a kan gonarka"],
  noClearImage: ["No clear picture of your field lately, so there's nothing to pay.", "Babu hoto mai kyau a 'yan makonnin nan. Ba za a caje ka ba."],
  aiIncluded: ["AI report in Hausa and English", "Rahoton AI da Hausa da Turanci"],
  included: ["included", "a ciki"],
  total: ["Total", "Jimilla"],
  notChargedNote: ["No clear picture, no charge.", "Idan babu hoto mai kyau, ba za a caje ka ba."],
  payAndScan: ["Scan for {a}", "Biya {a} ka yi bincike"],
  scanAutomatically: ["Scan automatically", "Yi bincike kai-tsaye"],
  paying: ["Paying with Fiber…", "Ana biya ta Fiber…"],
  confirming: ["Checking your payment…", "Ana tabbatar da biya…"],
  processing: ["Looking at your field…", "Ana karanta hoton tauraron dan Adam…"],
  paidIn: ["Paid {a} with Fiber in {s}", "An biya {a} ta Fiber cikin {s}"],
  seeMap: ["See the map", "Duba taswirar lafiya"],
  readReport: ["Read the report", "Karanta rahoto"],
  legendHealthy: ["Healthy", "Lafiya"],
  legendWeakening: ["Getting weaker", "Yana raguwa"],
  legendStressed: ["Struggling", "Matsala"],
  legendChanged: ["Changed", "Ya canza"],
  changedSince: ["Changed since last scan", "Abin da ya canza tun binciken baya"],
  showChange: ["Show change", "Nuna canji"],
  showHealth: ["Show health", "Nuna lafiya"],
  reportPending: ["Still writing your report. Check back in a minute.", "Ana rubuta rahoton. Duba nan da minti ɗaya."],
  reportFailed: ["Sorry, we couldn't write a report for this scan.", "Ba a iya rubuta rahoton wannan binciken ba."],
  listenReport: ["Listen to the report", "Saurari rahoton"],
  scanOf: ["Scan of {d}", "Binciken {d}"],
  stop: ["Stop", "Tsaya"],
  likelyCauses: ["Likely causes", "Abubuwan da ka iya jawo"],
  whatToCheck: ["What to check this week", "Abin da za a duba a wannan makon"],
  sendWhatsApp: ["Send on WhatsApp", "Aika ta WhatsApp"],
  caretakerBonus: ["Caretaker bonus", "Kyautar mai kula"],
  seasonSoFar: ["Season so far", "Kakar zuwa yanzu"],
  scans: ["Scans", "Bincike"],
  spent: ["Spent", "An kashe"],
  nextScan: ["Next scan", "Bincike na gaba"],
  healthByWeek: ["Crop health by week", "Lafiyar amfanin gona a kowane mako"],
  wholeField: ["Whole field", "Duk gonar"],
  typical: ["Normal for {c}", "Yadda {c} ke kasancewa"],
  notCharged: ["no clear picture, no charge", "babu hoto, ba a caje ba"],
  autoScan: ["Auto-scan", "Bincike kai-tsaye"],
  automaticScans: ["Automatic scans", "Bincike kai-tsaye"],
  perScan: ["{a} per scan", "{a} kowane bincike"],
  howOften: ["How often", "Sau nawa"],
  everyNDays: ["Every {n} days", "Duk kwana {n}"],
  passesNote: ["The satellite comes by about every 5 days. Cloudy days are skipped, and you don't pay for them.", "Tauraron Sentinel-2 na wucewa kusan duk kwana 5. Ana tsallake masu gajimare ba tare da caji ba."],
  seasonBudget: ["Season budget", "Kasafin kakar"],
  budgetNote: ["Pay once for the season. Scans and bonuses come out of it, and you get back whatever's left when you stop.", "Ana biya sau ɗaya daga tashar ka. Bincike da kyautar mai kula suna fita daga ciki, abin da ya rage yana dawowa idan ka tsaya."],
  aboutScans: ["about {n} scans", "kusan bincike {n}"],
  onlyOnChange: ["Only tell me when something changes", "Faɗakar da ni idan an sami canji kawai"],
  noMessageSame: ["We'll stay quiet if nothing has changed", "Babu saƙo idan gonar tana nan yadda take"],
  startAutoScans: ["Pay {a} and start", "Biya {a} ka fara"],
  stopAutoScans: ["Stop and get the rest back", "Dakatar ka karɓi sauran kuɗin"],
  budgetLeft: ["{a} left of {b}", "Saura {a} cikin {b}"],
  save: ["Save", "Ajiye"],
  saved: ["Saved", "An ajiye"],
  bonusPerPatch: ["Bonus for each patch that recovers", "Kyauta kan kowane sashe da ya warke"],
  bonusNote: ["When a weak patch comes back healthy, your caretakers get their bonus right away from the season budget.", "Idan sashen da aka gano yana da matsala ya warke a bincike na gaba, ana biyan masu kula nan take daga kasafin kakar."],
  caretakers: ["Caretakers", "Masu kula"],
  noCaretakers: ["No caretakers yet.", "Babu masu kula tukuna."],
  walletConnected: ["Fiber wallet connected", "An haɗa walat ɗin Fiber"],
  noWallet: ["No wallet yet", "Babu walat tukuna"],
  inviteWhatsApp: ["Invite a caretaker by WhatsApp", "Gayyaci mai kula ta WhatsApp"],
  remove: ["Remove", "Cire"],
  outbreakAlert: ["Outbreak alert", "Faɗakarwar ɓarkewar cuta"],
  noAlerts: ["No outbreak alerts near your fields right now.", "Babu faɗakarwa kusa da gonakinka."],
  scanMyField: ["Scan my field", "Bincika gonata"],
  share: ["Share", "Aika"],
  channelWithGonaki: ["Your Fiber balance", "Kuɗinka a Fiber"],
  addMoney: ["Add money", "Ƙara kuɗi"],
  closeChannel: ["Withdraw all", "Cire duka"],
  payments: ["Payments", "Biya"],
  noPayments: ["No payments yet.", "Babu biya tukuna."],
  signOut: ["Sign out", "Fita"],
  addMoneyTitle: ["Add money for scans", "Ƙara kuɗi don bincike"],
  addMoneyNote: ["Add money once for the season. Each scan takes its price from it in about a second. It's held in a Fiber channel between you and Gonaki.", "Za ka buɗe tashar biya ta Fiber ɗaya da Gonaki don kakar. Kowane bincike yana ɗaukar 'yan nairori cikin kusan daƙiƙa ɗaya."],
  howMuch: ["How much for this season?", "Nawa don wannan kakar?"],
  paidWithCkb: ["You pay in CKB at today's rate. Prices always show in naira.", "Ana biya da CKB daga walat ɗinka, ana canzawa lokacin da ka biya. Farashi yana nuna a naira koyaushe."],
  closeAnyTime: ["Withdraw any time. Whatever you didn't spend goes back to your wallet.", "Rufe tashar a kowane lokaci. Abin da ba ka kashe ba yana komawa walat ɗinka."],
  neverMore: ["Gonaki can never take more than you put in.", "Gonaki ba zai taɓa ɗaukar fiye da abin da ka saka ba."],
  openChannel: ["Add {a}", "Ƙara {a}"],
  channelOpen: ["Ready to use", "A shirye take"],
  goToFields: ["Go to my fields", "Je zuwa gonakina"],
  drawOutline: ["Draw outline", "Zana iyaka"],
  dropPin: ["Drop a pin", "Sa alama"],
  drawHint: ["Tap the corners of your field on the map. Drag a corner to move it.", "Taɓa kusurwoyin gonarka a taswira. Ja kusurwa don matsar da ita."],
  pinHint: ["Tap the middle of your field, then set its size. Drag the pin to move it.", "Taɓa tsakiyar gonarka, sannan ka saita girmanta. Ja alamar don matsar da ita."],
  fieldName: ["Field name", "Sunan gona"],
  crop: ["Crop", "Amfanin gona"],
  plantingDate: ["Planting date", "Ranar shuka"],
  season: ["Season", "Kaka"],
  dry: ["Dry-season irrigated", "Rani, ban ruwa"],
  rainy: ["Rainy season", "Damina"],
  size: ["Size (hectares)", "Girma (hekta)"],
  saveField: ["Save and see the price", "Ajiye ka ga farashi"],
  editField: ["Edit field", "Gyara gona"],
  editHint: ["Drag a corner to move it, or tap the map to add one.", "Ja kusurwa don matsar da ita, ko ka taɓa taswira don ƙara ɗaya."],
  saveChanges: ["Save changes", "Ajiye canje-canje"],
  ownerOnly: ["Only the field's owner can change it.", "Mai gonar ne kaɗai zai iya canza ta."],
  undo: ["Undo", "Soke na ƙarshe"],
  myLocation: ["Use my location", "Yi amfani da wurina"],
  joinTeam: ["Join a farm team", "Shiga ƙungiyar gona"],
  joined: ["You're now looking after {f}.", "Yanzu kana kula da {f}."],
  loading: ["Loading…", "Ana lodawa…"],
  tryAgain: ["Try again", "Sake gwadawa"],
  deleteField: ["Delete field", "Share gona"],
  deleteFieldConfirm: [
    "Delete {f}? Its scans and reports go with it. If there's season budget left, we send it back to your wallet first. You can't undo this.",
    "Za a share {f}? Bincike da rahotanninta za su tafi tare da ita. Idan akwai sauran kuɗin kasafin kaka, za mu fara mayar da shi walat ɗinka. Ba za a iya dawo da ita ba.",
  ],
  deleteFieldYes: ["Yes, delete it", "Ee, share ta"],
  deleteFieldKeep: ["Keep it", "A'a, bar ta"],
  history: ["History", "Tarihi"],
  inviteText: ["Join me in looking after {f} on Gonaki: {l}", "Ka shiga kula da {f} a Gonaki: {l}"],
  fieldsWeakened: ["{n} of {m} {c} fields within {k} km got weaker this week", "Gonakin {c} {n} cikin {m} a nisan kilomita {k} sun raunana a wannan makon"],
  signs: ["Signs", "Alamomi"],
  showMore: ["Show more", "Nuna ƙari"],
  paidScan: ["Scan", "Bincike"],
  paidBudget: ["Season budget", "Kasafin kaka"],
  gotBonus: ["Caretaker bonus", "Kyautar mai kula"],
  gotRefund: ["Refund", "Maida kuɗi"],
  status_queued: ["on its way", "yana kan hanya"],
  status_sending: ["sending", "ana aikawa"],
  status_pending: ["waiting", "ana jira"],
  status_paid: ["paid", "an biya"],
  status_failed: ["failed", "bai yi nasara ba"],
  status_expired: ["expired", "ya ƙare"],
  status_cancelled: ["cancelled", "an soke"],
  status_unknown: ["being checked", "ana dubawa"],
  noChannel: ["No money added yet. Add some to start scanning.", "Ba ka ƙara kuɗi ba tukuna. Ƙara kuɗi ka fara bincike."],
  yourWallet: ["Your CKB wallet", "Walat ɗinka na CKB"],
  walletBalance: ["Balance: {a}", "Ma'auni: {a}"],
  connectWalletNote: ["A wallet tab opens for JoyID and closes by itself once you are connected. Your keys stay with you.", "Shafin walat zai buɗe don JoyID, kuma zai rufe da kansa idan an haɗa. Makullanka suna wurinka."],
  openWalletTab: ["Open wallet tab", "Buɗe shafin walat"],
  connectWallet: ["Connect JoyID wallet", "Haɗa walat ɗin JoyID"],
  notEnoughCkb: ["You need at least {a} in your wallet.", "Walat ɗinka na bukatar aƙalla {a}."],
  buildingFunding: ["Getting the payment ready…", "Ana shirya tashar…"],
  signInWalletTab: ["Tap Sign with JoyID in the wallet tab. It closes by itself when you are done.", "Taɓa Sa hannu da JoyID a shafin walat. Zai rufe da kansa idan ka gama."],
  waitingForChain: ["Almost done. The CKB network takes about a minute to confirm.", "Ana jiran tabbatar da tashar. Yana ɗaukar kusan minti ɗaya."],
  startingWallet: ["Starting your Fiber wallet…", "Ana kunna walat ɗin Fiber…"],
  caretakerWalletNote: ["Your bonuses are paid into your own Fiber balance. Add a little money below so they can reach you.", "Ana biyan kyauta ta tashar Fiber ɗinka da Gonaki. Buɗe ɗaya don su iso gare ka."],
  walletTabTitle: ["Gonaki wallet tab", "Shafin walat na Gonaki"],
  walletTabOpenedNote: ["Gonaki opened this tab for your JoyID wallet. Approve here and it closes by itself.", "Gonaki ya buɗe wannan shafin don walat ɗin JoyID ɗinka. Ka amince a nan, zai rufe da kansa."],
  walletTabNote: ["Keep this tab open. When Gonaki asks for your approval, sign here.", "Bar wannan shafin a buɗe. Idan shafin Gonaki ya nemi buɗe tasha, sa hannu a nan."],
  testnetFaucet: ["Get testnet CKB", "Samo CKB na gwaji"],
  refresh: ["Refresh", "Sabunta"],
  connectJoyId: ["Connect JoyID", "Haɗa JoyID"],
  signRequest: ["Approve the payment", "Sa hannu kan biyan tasha"],
  signRequestNote: ["This puts the amount you chose aside for scans. Withdraw any time and get back what's left.", "Wannan zai kulle adadin da ka zaɓa a tasha da Gonaki. Za ka iya rufe ta a kowane lokaci ka karɓi sauran."],
  signWithJoyId: ["Sign with JoyID", "Sa hannu da JoyID"],
  signedGoBack: ["Done. Go back to the Gonaki tab.", "An sa hannu. Koma shafin Gonaki."],
  walletTabConnectNote: ["Connect JoyID to approve Gonaki's payments. Your keys stay with you.", "Haɗa JoyID don amincewa da biyan Gonaki. Makullanka suna wurinka."],
  connectedGoBack: ["Connected. Go back to the Gonaki tab.", "An haɗa. Koma shafin Gonaki."],
  walletTabReplaced: ["A newer wallet tab is open, so this one is no longer used. You can close it.", "An buɗe sabon shafin walat, don haka ba a amfani da wannan. Za ka iya rufe shi."],
  nothingToSign: ["Nothing to sign yet. Go back to the Gonaki tab.", "Babu abin sa hannu tukuna. Koma shafin Gonaki."],
  paymentNotThrough: ["The payment didn't go through. You weren't charged.", "Biyan bai yi nasara ba. Ba a caje ka ba."],
  paymentBeingChecked: ["Payment sent. We're still confirming it. This won't take long.", "An aika biyanka. Gonaki na tabbatar da shi, zai kammala nan ba da jimawa ba."],
  checkAgain: ["Check again", "Sake dubawa"],
  less: ["Less", "Rage"],
  more: ["More", "Ƙara"],
  closingNote: ["Withdrawing. Your money will be back in your wallet in about two minutes.", "Ana cirewa. Sauran kuɗin zai koma walat ɗinka nan da kusan minti biyu."],
  tapToConfirmClose: ["Tap again to withdraw", "Sake taɓawa don cirewa"],
  cancelStuckChannel: ["Cancel and start again", "Soke ka sake farawa"],
  inviteMissing: ["This invite link is broken. Ask the farm owner to send it again.", "Wannan hanyar gayyata ba ta cika ba. Ka nemi mai gona ya sake aiko ta."],
  refundSent: ["{a} is going back into your Fiber balance.", "{a} na komawa cikin kuɗinka a Fiber."],
  channelOpening: ["Opening", "Ana buɗewa"],
  channelClosing: ["Closing", "Ana rufewa"],
} as const satisfies Record<string, readonly [string, string]>;

export type StringKey = keyof typeof STRINGS;

interface LangContext {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
}

const Context = createContext<LangContext | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ha");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved === "ha" || saved === "en") setLangState(saved);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {}
  }, []);

  const t = useCallback(
    (key: StringKey, vars?: Record<string, string | number>) => {
      let text: string = STRINGS[key][lang === "ha" ? 1 : 0];
      for (const [name, value] of Object.entries(vars ?? {})) text = text.replace(`{${name}}`, String(value));

      return text;
    },
    [lang],
  );

  return <Context.Provider value={{ lang, setLang, t }}>{children}</Context.Provider>;
}

export function useLang(): LangContext {
  const context = useContext(Context);
  if (!context) throw new Error("useLang needs LangProvider");

  return context;
}
