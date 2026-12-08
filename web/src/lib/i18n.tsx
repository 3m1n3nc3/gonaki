"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Lang } from "./types";

const LANG_KEY = "gonaki.lang";

/** Interface text in English and Hausa. The Hausa is a draft for a native speaker to review. */
const STRINGS = {
  tagline: ["See your farm from space. Pay only for the scans you need.", "Duba gonarka daga sararin sama. Ka biya kuɗin binciken da kake bukata kawai."],
  chooseLanguage: ["Choose your language", "Zaɓi harshe"],
  bothLanguages: ["Reports come in both languages. You can change this later.", "Rahotanni suna zuwa da harsunan biyu. Za ka iya canzawa daga baya."],
  phone: ["Phone number", "Lambar waya"],
  codeSent: ["We send a one-time code by SMS.", "Za mu aiko maka da lambar sirri ta SMS."],
  code: ["Code", "Lambar sirri"],
  demoCode: ["Demo: your code is", "Gwaji: lambarka ita ce"],
  continue: ["Continue", "Ci gaba"],
  signIn: ["Sign in", "Shiga"],
  caretakerInvite: ["Caretaker with an invite link? Open the link on this phone.", "Kai mai kula da gona ne da gayyata? Buɗe hanyar a wannan wayar."],
  myFields: ["My fields", "Gonakina"],
  hello: ["Hello", "Sannu"],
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
  autoEvery: ["auto-scan every {n} days", "bincike kai-tsaye duk kwana {n}"],
  healthy: ["Healthy, on track", "Lafiya, yana tafiya daidai"],
  weakening: ["Weakening", "Yana raguwa"],
  stressed: ["Stressed", "Yana cikin matsala"],
  outOfSeason: ["Out of season", "Ba lokacin noma ba"],
  noData: ["No clear view", "Babu hoto mai kyau"],
  newScan: ["New scan", "Sabon bincike"],
  clearImageFrom: ["Clear image ready from {d}", "Akwai hoto mai kyau daga {d}"],
  cloudOver: ["{p}% cloud over your field", "Gajimare {p}% a kan gonarka"],
  noClearImage: ["No clear image in the last weeks. You are not charged.", "Babu hoto mai kyau a 'yan makonnin nan. Ba za a caje ka ba."],
  aiIncluded: ["AI report in Hausa and English", "Rahoton AI da Hausa da Turanci"],
  included: ["included", "a ciki"],
  total: ["Total", "Jimilla"],
  notChargedNote: ["If no clear image exists, you are not charged.", "Idan babu hoto mai kyau, ba za a caje ka ba."],
  payAndScan: ["Pay {a} and scan", "Biya {a} ka yi bincike"],
  scanAutomatically: ["Scan automatically", "Yi bincike kai-tsaye"],
  paying: ["Paying over Fiber…", "Ana biya ta Fiber…"],
  confirming: ["Confirming payment…", "Ana tabbatar da biya…"],
  processing: ["Reading the satellite image…", "Ana karanta hoton tauraron dan Adam…"],
  paidIn: ["Paid {a} over Fiber in {s}", "An biya {a} ta Fiber cikin {s}"],
  seeMap: ["See health map", "Duba taswirar lafiya"],
  readReport: ["Read the report", "Karanta rahoto"],
  legendHealthy: ["Healthy", "Lafiya"],
  legendWeakening: ["Weakening", "Yana raguwa"],
  legendStressed: ["Stressed", "Matsala"],
  legendChanged: ["Changed", "Ya canza"],
  changedSince: ["Changed since last scan", "Abin da ya canza tun binciken baya"],
  showChange: ["Show change", "Nuna canji"],
  showHealth: ["Show health", "Nuna lafiya"],
  reportPending: ["The report is being written. Check back in a minute.", "Ana rubuta rahoton. Duba nan da minti ɗaya."],
  reportFailed: ["The report could not be written for this scan.", "Ba a iya rubuta rahoton wannan binciken ba."],
  listen: ["Listen", "Saurara"],
  stop: ["Stop", "Tsaya"],
  likelyCauses: ["Likely causes", "Abubuwan da ka iya jawo"],
  whatToCheck: ["What to check this week", "Abin da za a duba a wannan makon"],
  shareWhatsApp: ["Share with caretaker on WhatsApp", "Aika wa mai kula ta WhatsApp"],
  caretakerBonus: ["Caretaker bonus", "Kyautar mai kula"],
  seasonSoFar: ["Season so far", "Kakar zuwa yanzu"],
  scans: ["Scans", "Bincike"],
  spent: ["Spent", "An kashe"],
  nextScan: ["Next scan", "Bincike na gaba"],
  healthByWeek: ["Crop health by week", "Lafiyar amfanin gona a kowane mako"],
  wholeField: ["Whole field", "Duk gonar"],
  typical: ["Typical for {c}", "Yadda {c} ke kasancewa"],
  notCharged: ["no clear image, not charged", "babu hoto, ba a caje ba"],
  autoScan: ["Auto-scan", "Bincike kai-tsaye"],
  automaticScans: ["Automatic scans", "Bincike kai-tsaye"],
  perScan: ["{a} per scan", "{a} kowane bincike"],
  howOften: ["How often", "Sau nawa"],
  everyNDays: ["Every {n} days", "Duk kwana {n}"],
  passesNote: ["Sentinel-2 passes about every 5 days. Cloudy passes are skipped and not charged.", "Tauraron Sentinel-2 na wucewa kusan duk kwana 5. Ana tsallake masu gajimare ba tare da caji ba."],
  seasonBudget: ["Season budget", "Kasafin kakar"],
  budgetNote: ["Paid once from your channel. Scans and caretaker bonuses come out of it, and what is left comes back when you stop.", "Ana biya sau ɗaya daga tashar ka. Bincike da kyautar mai kula suna fita daga ciki, abin da ya rage yana dawowa idan ka tsaya."],
  aboutScans: ["about {n} scans", "kusan bincike {n}"],
  onlyOnChange: ["Only alert me on change", "Faɗakar da ni idan an sami canji kawai"],
  noMessageSame: ["No message when the field looks the same", "Babu saƙo idan gonar tana nan yadda take"],
  startAutoScans: ["Pay {a} and start", "Biya {a} ka fara"],
  stopAutoScans: ["Stop auto-scans and get the rest back", "Dakatar ka karɓi sauran kuɗin"],
  budgetLeft: ["{a} left of {b}", "Saura {a} cikin {b}"],
  save: ["Save", "Ajiye"],
  saved: ["Saved", "An ajiye"],
  bonusPerPatch: ["Bonus per recovered patch", "Kyauta kan kowane sashe da ya warke"],
  bonusNote: ["When a patch flagged in one scan is healthy again in the next, your caretakers are paid straight away from the season budget.", "Idan sashen da aka gano yana da matsala ya warke a bincike na gaba, ana biyan masu kula nan take daga kasafin kakar."],
  caretakers: ["Caretakers", "Masu kula"],
  noCaretakers: ["No caretakers yet.", "Babu masu kula tukuna."],
  walletConnected: ["Fiber wallet connected", "An haɗa walat ɗin Fiber"],
  noWallet: ["No wallet yet", "Babu walat tukuna"],
  inviteWhatsApp: ["Invite a caretaker by WhatsApp", "Gayyaci mai kula ta WhatsApp"],
  remove: ["Remove", "Cire"],
  outbreakAlert: ["Outbreak alert", "Faɗakarwar ɓarkewar cuta"],
  noAlerts: ["No outbreak alerts near your fields.", "Babu faɗakarwa kusa da gonakinka."],
  scanMyField: ["Scan my field", "Bincika gonata"],
  share: ["Share", "Aika"],
  channelWithGonaki: ["Fiber channel with Gonaki", "Tashar Fiber da Gonaki"],
  addMoney: ["Add money", "Ƙara kuɗi"],
  closeChannel: ["Close channel", "Rufe tasha"],
  payments: ["Payments", "Biya"],
  noPayments: ["No payments yet.", "Babu biya tukuna."],
  signOut: ["Sign out", "Fita"],
  addMoneyTitle: ["Add money for scans", "Ƙara kuɗi don bincike"],
  addMoneyNote: ["You open one Fiber payment channel with Gonaki for the season. Each scan takes a few naira from it in about a second.", "Za ka buɗe tashar biya ta Fiber ɗaya da Gonaki don kakar. Kowane bincike yana ɗaukar 'yan nairori cikin kusan daƙiƙa ɗaya."],
  howMuch: ["How much for this season?", "Nawa don wannan kakar?"],
  paidWithCkb: ["Paid with CKB from your wallet, converted at the moment you pay. Prices always show in naira.", "Ana biya da CKB daga walat ɗinka, ana canzawa lokacin da ka biya. Farashi yana nuna a naira koyaushe."],
  closeAnyTime: ["Close the channel any time. What you didn't spend comes back to your wallet.", "Rufe tashar a kowane lokaci. Abin da ba ka kashe ba yana komawa walat ɗinka."],
  neverMore: ["Gonaki can never take more than the channel holds.", "Gonaki ba zai taɓa ɗaukar fiye da abin da ke cikin tashar ba."],
  openChannel: ["Open channel with {a}", "Buɗe tasha da {a}"],
  channelOpen: ["Channel open", "Tasha a buɗe take"],
  goToFields: ["Go to my fields", "Je zuwa gonakina"],
  drawOutline: ["Draw outline", "Zana iyaka"],
  dropPin: ["Drop a pin + size", "Sa alama + girma"],
  drawHint: ["Tap the corners of your field on the map.", "Taɓa kusurwoyin gonarka a taswira."],
  pinHint: ["Tap the middle of your field, then set its size.", "Taɓa tsakiyar gonarka, sannan ka saita girmanta."],
  fieldName: ["Field name", "Sunan gona"],
  crop: ["Crop", "Amfanin gona"],
  plantingDate: ["Planting date", "Ranar shuka"],
  season: ["Season", "Kaka"],
  dry: ["Dry-season irrigated", "Rani, ban ruwa"],
  rainy: ["Rainy season", "Damina"],
  size: ["Size (hectares)", "Girma (hekta)"],
  saveField: ["Save field and see scan price", "Ajiye gona ka ga farashin bincike"],
  undo: ["Undo last point", "Soke maki na ƙarshe"],
  myLocation: ["Use my location", "Yi amfani da wurina"],
  joinTeam: ["Join a farm team", "Shiga ƙungiyar gona"],
  joined: ["You now look after {f}.", "Yanzu kana kula da {f}."],
  loading: ["Loading…", "Ana lodawa…"],
  tryAgain: ["Try again", "Sake gwadawa"],
  deleteField: ["Delete field", "Share gona"],
  history: ["History", "Tarihi"],
  inviteText: ["Join me in looking after {f} on Gonaki: {l}", "Ka shiga kula da {f} a Gonaki: {l}"],
  fieldsWeakened: ["{n} of {m} {c} fields within {k} km weakened this week", "Gonakin {c} {n} cikin {m} a nisan kilomita {k} sun raunana a wannan makon"],
  signs: ["Signs", "Alamomi"],
  showMore: ["Show more", "Nuna ƙari"],
  paidScan: ["Scan", "Bincike"],
  paidBudget: ["Season budget", "Kasafin kaka"],
  gotBonus: ["Caretaker bonus", "Kyautar mai kula"],
  gotRefund: ["Refund", "Maida kuɗi"],
  status_queued: ["queued", "a layi"],
  status_sending: ["sending", "ana aikawa"],
  status_pending: ["waiting", "ana jira"],
  status_paid: ["paid", "an biya"],
  status_failed: ["failed", "bai yi nasara ba"],
  status_expired: ["expired", "ya ƙare"],
  status_cancelled: ["cancelled", "an soke"],
  status_unknown: ["being checked", "ana dubawa"],
  noChannel: ["No channel yet. Add money to start.", "Babu tasha tukuna. Ƙara kuɗi ka fara."],
  yourWallet: ["Your CKB wallet", "Walat ɗinka na CKB"],
  walletBalance: ["Balance: {a}", "Ma'auni: {a}"],
  connectWalletNote: ["Connect JoyID in the wallet tab. It signs the channel payment; your keys stay with you.", "Haɗa JoyID a shafin walat. Shi ne zai sa hannu kan biyan tashar; makullanka suna wurinka."],
  openWalletTab: ["Open wallet tab", "Buɗe shafin walat"],
  connectWallet: ["Connect JoyID wallet", "Haɗa walat ɗin JoyID"],
  notEnoughCkb: ["Your wallet needs at least {a}.", "Walat ɗinka na bukatar aƙalla {a}."],
  buildingFunding: ["Preparing the channel…", "Ana shirya tashar…"],
  signInWalletTab: ["Switch to the wallet tab and tap Sign.", "Koma shafin walat ka taɓa Sa hannu."],
  waitingForChain: ["Waiting for the chain to confirm the channel. This takes about a minute.", "Ana jiran tabbatar da tashar. Yana ɗaukar kusan minti ɗaya."],
  startingWallet: ["Starting your Fiber wallet…", "Ana kunna walat ɗin Fiber…"],
  caretakerWalletNote: ["Bonuses are paid into your own Fiber channel with Gonaki. Open one so they can reach you.", "Ana biyan kyauta ta tashar Fiber ɗinka da Gonaki. Buɗe ɗaya don su iso gare ka."],
  walletTabTitle: ["Gonaki wallet tab", "Shafin walat na Gonaki"],
  walletTabNote: ["Keep this tab open. When the Gonaki tab asks to open a channel, sign it here.", "Bar wannan shafin a buɗe. Idan shafin Gonaki ya nemi buɗe tasha, sa hannu a nan."],
  testnetFaucet: ["Get testnet CKB", "Samo CKB na gwaji"],
  refresh: ["Refresh", "Sabunta"],
  connectJoyId: ["Connect JoyID", "Haɗa JoyID"],
  signRequest: ["Sign the channel payment", "Sa hannu kan biyan tasha"],
  signRequestNote: ["This locks the amount you chose in a channel with Gonaki. You can close it any time and get the rest back.", "Wannan zai kulle adadin da ka zaɓa a tasha da Gonaki. Za ka iya rufe ta a kowane lokaci ka karɓi sauran."],
  signWithJoyId: ["Sign with JoyID", "Sa hannu da JoyID"],
  signedGoBack: ["Signed. Go back to the Gonaki tab.", "An sa hannu. Koma shafin Gonaki."],
  nothingToSign: ["Nothing to sign yet. Go back to the Gonaki tab.", "Babu abin sa hannu tukuna. Koma shafin Gonaki."],
  paymentNotThrough: ["The payment did not go through. You were not charged.", "Biyan bai yi nasara ba. Ba a caje ka ba."],
  paymentBeingChecked: ["Your payment was sent. Gonaki is still confirming it and will finish shortly.", "An aika biyanka. Gonaki na tabbatar da shi, zai kammala nan ba da jimawa ba."],
  checkAgain: ["Check again", "Sake dubawa"],
  less: ["Less", "Rage"],
  more: ["More", "Ƙara"],
  closingNote: ["Closing. The rest goes back to your wallet once the chain confirms, in about two minutes.", "Ana rufewa. Sauran kuɗin zai koma walat ɗinka bayan an tabbatar, kusan minti biyu."],
  tapToConfirmClose: ["Tap again to close", "Sake taɓawa don rufewa"],
  cancelStuckChannel: ["Cancel this channel and start again", "Soke wannan tasha ka sake farawa"],
  inviteMissing: ["This invite link is incomplete. Ask the farm owner to send it again.", "Wannan hanyar gayyata ba ta cika ba. Ka nemi mai gona ya sake aiko ta."],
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
