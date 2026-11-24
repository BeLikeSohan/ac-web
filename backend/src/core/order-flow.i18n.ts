/** Fixed, backend-written texts for the order flow, in English, Bangla and Banglish. */
export type Lang = 'en' | 'bn' | 'bnl';

const BANGLA_SCRIPT = /[ঀ-৿]/;
const BANGLISH_WORDS =
  /\b(ami|amar|apni|apnar|chai|chaibo|lagbe|nibo|nebo|korbo|korben|korte|dite|dibo|ache|ase|achhe|nai|nei|koto|dam|kemon|kothay|thikana|hya|hyan|thik|eta|ota|kina|korun|pathan|pathiye|dao|den|bhai|vai|apu|obostha|kobe|dhonnobad|kinbo|kinte)\b/i;

/** Newest customer text first; the first one that is clearly Bangla or Banglish decides. */
export function detectLanguage(recentCustomerTexts: string[]): Lang {
  for (let i = recentCustomerTexts.length - 1; i >= 0; i--) {
    const t = recentCustomerTexts[i];
    if (BANGLA_SCRIPT.test(t)) return 'bn';
    if (BANGLISH_WORDS.test(t)) return 'bnl';
  }
  return 'en';
}

export type Rejection =
  | { field: 'productId' }
  | { field: 'quantity' }
  | { field: 'phone' }
  | { field: 'address' }
  | { field: 'size'; options: string[] }
  | { field: 'color'; options: string[] };

export interface SummaryData {
  productName: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
  currency: string;
  customerName: string;
  phone: string;
  address: string;
}

export interface Alternative {
  name: string;
  price: number;
  stock: number;
}

export const money = (n: number) => String(Number(n.toFixed(2)));

interface Strings {
  confirmQuestion: string;
  summary(d: SummaryData): string;
  orderPlaced(orderNumber: number, total: number, currency: string): string;
  outOfStock(name: string, available: number): string;
  alternatives(list: Alternative[], currency: string): string;
  prefillAsk(details: string[]): string;
  reject(r: Rejection): string;
}

const en: Strings = {
  confirmQuestion: 'Confirm? (yes/no)',
  summary: (d) =>
    [
      'Order summary:',
      `Product: ${d.productName}${variant(d, 'Size', 'Color')}`,
      `Quantity: ${d.quantity} x ${money(d.unitPrice)} ${d.currency}`,
      `Total: ${money(d.total)} ${d.currency}`,
      `Name: ${d.customerName}`,
      `Phone: ${d.phone}`,
      `Address: ${d.address}`,
    ].join('\n'),
  orderPlaced: (n, total, cur) =>
    `Your order #${n} is confirmed! Total: ${money(total)} ${cur}. Thank you!`,
  outOfStock: (name, available) =>
    available > 0
      ? `Sorry, only ${available} of "${name}" left in stock.`
      : `Sorry, "${name}" is out of stock.`,
  alternatives: (list, cur) =>
    list.length
      ? `In-stock alternatives:\n${list.map((a) => altLine(a, cur)).join('\n')}\nWould you like one of these instead?`
      : 'Tell me if you would like to order something else.',
  prefillAsk: (details) =>
    `I have these details on file:\n${details.join('\n')}\nAre they correct? Reply "yes", or send the new details.`,
  reject: (r) => {
    switch (r.field) {
      case 'productId':
        return "Sorry, I couldn't find that product. Which item would you like?";
      case 'quantity':
        return 'Please choose a quantity between 1 and 10.';
      case 'phone':
        return "That phone number doesn't look right. Please send a Bangladeshi mobile number like 01XXXXXXXXX.";
      case 'address':
        return 'Please send a fuller delivery address (at least 10 characters, with area and road/house).';
      case 'size':
        return `That size isn't available. Options: ${r.options.join(', ')}.`;
      case 'color':
        return `That color isn't available. Options: ${r.options.join(', ')}.`;
    }
  },
};

const bn: Strings = {
  confirmQuestion: 'নিশ্চিত করবেন? (হ্যাঁ/না)',
  summary: (d) =>
    [
      'অর্ডারের সারাংশ:',
      `পণ্য: ${d.productName}${variant(d, 'সাইজ', 'রং')}`,
      `পরিমাণ: ${d.quantity} x ${money(d.unitPrice)} ${d.currency}`,
      `মোট: ${money(d.total)} ${d.currency}`,
      `নাম: ${d.customerName}`,
      `ফোন: ${d.phone}`,
      `ঠিকানা: ${d.address}`,
    ].join('\n'),
  orderPlaced: (n, total, cur) =>
    `আপনার অর্ডার #${n} নিশ্চিত হয়েছে! মোট: ${money(total)} ${cur}। ধন্যবাদ!`,
  outOfStock: (name, available) =>
    available > 0
      ? `দুঃখিত, "${name}" মাত্র ${available}টি স্টকে আছে।`
      : `দুঃখিত, "${name}" স্টকে নেই।`,
  alternatives: (list, cur) =>
    list.length
      ? `স্টকে আছে এমন বিকল্প:\n${list.map((a) => altLine(a, cur)).join('\n')}\nএগুলোর একটি নিতে চান?`
      : 'অন্য কিছু অর্ডার করতে চাইলে জানান।',
  prefillAsk: (details) =>
    `আপনার এই তথ্যগুলো আমাদের কাছে আছে:\n${details.join('\n')}\nঠিক আছে? "হ্যাঁ" লিখুন, অথবা নতুন তথ্য পাঠান।`,
  reject: (r) => {
    switch (r.field) {
      case 'productId':
        return 'দুঃখিত, পণ্যটি খুঁজে পাইনি। কোনটি নিতে চান?';
      case 'quantity':
        return 'অনুগ্রহ করে ১ থেকে ১০ এর মধ্যে পরিমাণ দিন।';
      case 'phone':
        return 'ফোন নম্বরটি সঠিক মনে হচ্ছে না। অনুগ্রহ করে 01XXXXXXXXX ফরম্যাটে একটি মোবাইল নম্বর দিন।';
      case 'address':
        return 'অনুগ্রহ করে আরও বিস্তারিত ঠিকানা দিন (কমপক্ষে ১০ অক্ষর, এলাকা ও রাস্তা/বাড়ি সহ)।';
      case 'size':
        return `এই সাইজ নেই। বিকল্প: ${r.options.join(', ')}।`;
      case 'color':
        return `এই রং নেই। বিকল্প: ${r.options.join(', ')}।`;
    }
  },
};

const bnl: Strings = {
  confirmQuestion: 'Confirm korben? (hya/na)',
  summary: (d) =>
    [
      'Order summary:',
      `Product: ${d.productName}${variant(d, 'Size', 'Color')}`,
      `Poriman: ${d.quantity} x ${money(d.unitPrice)} ${d.currency}`,
      `Mot: ${money(d.total)} ${d.currency}`,
      `Nam: ${d.customerName}`,
      `Phone: ${d.phone}`,
      `Thikana: ${d.address}`,
    ].join('\n'),
  orderPlaced: (n, total, cur) =>
    `Apnar order #${n} confirm hoyeche! Mot: ${money(total)} ${cur}. Dhonnobad!`,
  outOfStock: (name, available) =>
    available > 0
      ? `Dukkhito, "${name}" matro ${available}ta stock e ache.`
      : `Dukkhito, "${name}" stock e nei.`,
  alternatives: (list, cur) =>
    list.length
      ? `Stock e ache emon bikolpo:\n${list.map((a) => altLine(a, cur)).join('\n')}\nEgulor moddhe kono ta nite chan?`
      : 'Onno kichu order korte chaile janan.',
  prefillAsk: (details) =>
    `Apnar ei tothyo gulo amader kache ache:\n${details.join('\n')}\nThik ache? "hya" likhun, othoba notun tothyo pathan.`,
  reject: (r) => {
    switch (r.field) {
      case 'productId':
        return 'Dukkhito, product ta khuje pai ni. Kon ta nite chan?';
      case 'quantity':
        return 'Onugroho kore 1 theke 10 er moddhe poriman din.';
      case 'phone':
        return 'Phone number ta thik mone hocche na. Onugroho kore 01XXXXXXXXX format e ekta mobile number din.';
      case 'address':
        return 'Onugroho kore aro bistarito thikana din (kompokkhe 10 okkhor, area ar road/bari shoho).';
      case 'size':
        return `Ei size nei. Bikolpo: ${r.options.join(', ')}.`;
      case 'color':
        return `Ei color nei. Bikolpo: ${r.options.join(', ')}.`;
    }
  },
};

const STRINGS: Record<Lang, Strings> = { en, bn, bnl };
export const strings = (lang: Lang): Strings => STRINGS[lang];

function variant(d: SummaryData, sizeLabel: string, colorLabel: string) {
  const parts: string[] = [];
  if (d.size) parts.push(`${sizeLabel}: ${d.size}`);
  if (d.color) parts.push(`${colorLabel}: ${d.color}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function altLine(a: Alternative, currency: string) {
  return `- ${a.name} - ${money(a.price)} ${currency} (${a.stock} in stock)`;
}
