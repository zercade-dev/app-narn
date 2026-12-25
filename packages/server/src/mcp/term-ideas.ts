import { termMatchesText, type GlossaryTerm, type StringEntry } from '@zercade-dev/narn-shared';
import { takeTurns } from '../utils/take-turns.js';

/** A word in fewer strings than this needs no agreement on its translation. */
const MIN_STRINGS = 4;
const MAX_IDEAS = 60;
/** Two words belong together when they share this part of the strings they occur in. */
const MOSTLY = 0.8;
/** Longer words would not fit into their own example. They are a sentence, not a term. */
const MAX_EXAMPLE_LENGTH = 80;
/** How much of one text is read. The game takes 1,000 characters at most. */
const MAX_TEXT = 5_000;

export interface TermIdea {
  /** One word or several, as the example spells them. */
  words: string;
  /** How many strings they occur in. */
  strings: number;
  /** A short text that uses them, or a part of it. */
  example: string;
}

export interface TermIdeas {
  /** The best ideas first. */
  ideas: TermIdea[];
  /** How many more there are. */
  more: number;
}

interface Word {
  text: string;
  /** The same for every spelling, see {@link keyOf}. */
  key: string;
  spaceBefore: boolean;
  /** Whether it was put together from several words. */
  joined: boolean;
  /** Whether it is a common word, kept because it may be part of a name. */
  common: boolean;
}

/** Words that follow each other with nothing but a space between them. */
type Phrase = Word[];

interface SplitText {
  source: string;
  phrases: Phrase[];
}

interface Count {
  word: Word;
  /** The two words of a pair. */
  parts: Word[];
  strings: number;
  example: string;
}

/**
 * Words and pairs of words that occur in many strings and have no term yet.
 * Works for languages that write words without spaces between them, too.
 */
export async function findTermIdeas(
  entries: readonly StringEntry[],
  sourceLanguage: string,
  knownTerms: readonly GlossaryTerm[],
): Promise<TermIdeas> {
  const pause = takeTurns();
  const split = splitter(sourceLanguage);
  const texts: SplitText[] = [];
  for (const { sourceText } of entries) {
    await pause();
    const source = sourceText.slice(0, MAX_TEXT);
    texts.push({ source, phrases: split(source) });
  }
  const counts = await countWords(texts, pause);
  const joined: SplitText[] = [];
  for (const { source, phrases } of texts) {
    await pause();
    joined.push({ source, phrases: phrases.flatMap((phrase) => joinPartners(phrase, counts)) });
  }
  const found = await countWords(joined, pause);

  // "Rush" says nothing new next to "Boss Rush" if it hardly ever stands alone.
  const covered = new Set<string>();
  for (const { parts, strings } of found.values()) {
    for (const { key } of parts) {
      if (strings >= MOSTLY * found.get(key)!.strings) covered.add(key);
    }
  }

  const known = knownTerms.map(({ source }) => keyOf(source));
  const knownText = known.join('\n');
  // Comparing builds a pattern, which is too slow to do for thousands of words.
  const knownWords = new Set(known.flatMap((term) => [term, ...term.split(' ')]));
  const isKnown = ({ key }: Word) =>
    knownWords.has(key) || (knownText.includes(key) && termMatchesText(key, knownText));
  // Several words are more often a name than one is, but occur in fewer strings.
  const weight = ({ word, strings }: Count) => (word.joined ? 2 * strings : strings);
  const ranked = [...found.values()]
    .filter(
      ({ word, strings }) =>
        strings >= MIN_STRINGS &&
        !covered.has(word.key) &&
        LONG_ENOUGH.test(word.text) &&
        word.text.length <= MAX_EXAMPLE_LENGTH &&
        !isKnown(word),
    )
    .sort((a, b) => weight(b) - weight(a));

  return {
    ideas: ranked.slice(0, MAX_IDEAS).map(({ word, strings, example }) => ({
      words: word.text,
      strings,
      example: cutAround(word.text, example),
    })),
    more: Math.max(0, ranked.length - MAX_IDEAS),
  };
}

/** Letter case and the kind of apostrophe don't make another word. */
const keyOf = (text: string) => text.toLowerCase().replaceAll('’', "'");

/** One word made of several that follow each other. */
function join(words: readonly Word[]): Word {
  const { spaceBefore } = words[0]!;
  const text = words.map((word, i) => (i > 0 && word.spaceBefore ? ' ' : '') + word.text).join('');
  return { text, key: keyOf(text), spaceBefore, joined: true, common: false };
}

/** Counts the strings of every word and every pair of neighbours. */
async function countWords(
  texts: readonly SplitText[],
  pause: () => Promise<void>,
): Promise<Map<string, Count>> {
  const counts = new Map<string, Count>();
  for (const { source, phrases } of texts) {
    await pause();
    const inText = new Map<string, Pick<Count, 'word' | 'parts'>>();
    for (const phrase of phrases) {
      for (const [i, word] of phrase.entries()) {
        inText.set(word.key, { word, parts: [] });
        if (i === 0) continue;
        const parts = [phrase[i - 1]!, word];
        const pair = join(parts);
        inText.set(pair.key, { word: pair, parts });
      }
    }
    for (const [key, { word, parts }] of inText) {
      const count = counts.get(key) ?? { word, parts, strings: 0, example: '' };
      counts.set(key, count);
      count.strings += 1;
      // The words alone would be no example.
      if (source === word.text) continue;
      if (count.example && source.length >= count.example.length) continue;
      count.word = word;
      count.example = source;
    }
  }
  return counts;
}

/**
 * Makes one word of neighbours that hardly occur apart. That finds names, also
 * in Chinese, where an unknown name falls into single characters. A common word
 * that belongs to no neighbour ends the phrase.
 */
function joinPartners(phrase: Phrase, counts: ReadonlyMap<string, Count>): Phrase[] {
  const stringsOf = (word: Word) => counts.get(word.key)!.strings;
  const belongTogether = (a: Word, b: Word) => {
    const together = stringsOf(join([a, b]));
    if (together < MIN_STRINGS) return false;
    // 可 is in many texts, but 莉 hardly ever without it: 可莉 is a name.
    const rare = a.common ? b : a;
    if (a.common !== b.common && ONE_CHARACTER.test(rare.text)) {
      return together >= MOSTLY * stringsOf(rare);
    }
    return together >= MOSTLY * Math.max(stringsOf(a), stringsOf(b));
  };

  const groups: Word[][] = [];
  for (const [i, word] of phrase.entries()) {
    const before = phrase[i - 1];
    if (before && belongTogether(before, word)) groups.at(-1)!.push(word);
    else groups.push([word]);
  }

  const phrases: Phrase[] = [[]];
  for (const group of groups) {
    const word = group.length === 1 ? group[0]! : join(group);
    if (word.common) phrases.push([]);
    else phrases.at(-1)!.push(word);
  }
  return phrases;
}

function cutAround(words: string, text: string): string {
  if (text.length <= MAX_EXAMPLE_LENGTH) return text;
  const middle = text.indexOf(words) + words.length / 2;
  const start = Math.max(0, Math.floor(middle - MAX_EXAMPLE_LENGTH / 2));
  const end = start + MAX_EXAMPLE_LENGTH;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

const HAS_LETTER = /\p{L}/u;
/** At least two letters, or one character that can be a word by itself. */
const LONG_ENOUGH = /[\p{L}\p{M}]{2}|[\p{Script=Han}\p{Script=Hangul}]/u;
/** Particles and endings in Japanese. */
const ONLY_HIRAGANA = /^\p{Script=Hiragana}+$/u;
const ONE_CHARACTER = /^\p{Script=Han}$/u;
/** Chinese characters that do nothing but grammar. Other common ones, like 可, are in names too. */
const PARTICLE = /^[的了着著们們吗嗎吧呢啊是在和与與或及而于於]$/u;
/** Tags, and what is between them. */
const PARTS = /<[^<>]*>|[^<]+|</g;
const isTag = (part: string) => part.startsWith('<') && part.endsWith('>');
/** A tag can stand in the middle of a name, but not a variable or a line break. */
const BREAKS = /\{[^{}]*\}|\\.|%[\w$.]+/g;
/** Common words that lose their last vowel and stick to the next word, as in "l'épée". */
const SHORTENED: Record<string, RegExp> = {
  fr: /(?<!\p{L})(?:[cdjlmnst]|(?:jus|lors|puis|quoi)?qu)['’](?=\p{L})/giu,
  it: /(?<!\p{L})(?:[cdlmnstv]|gl|un|(?:a|da|de|ne|su|que)ll|quest|anch|com|cos|dov)['’](?=\p{L})/giu,
};

/** Splits texts into words. Common words, numbers and punctuation end a phrase. */
function splitter(language: string): (text: string) => Phrase[] {
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  const common = new Set(COMMON_WORDS[language]?.split(/\s+/));
  const shortened = SHORTENED[language];
  return (text) => {
    const phrases: Phrase[] = [[]];
    let spaceBefore = false;
    const parts = text.match(PARTS) ?? [];
    const withoutTags = parts.filter((part) => !isTag(part)).join('');
    let plain = withoutTags.replace(BREAKS, '\n');
    if (shortened) plain = plain.replace(shortened, '\n');
    for (const { segment } of segmenter.segment(plain)) {
      const key = keyOf(segment);
      const isCommon = common.has(key);
      const canBeInName = !isCommon || (ONE_CHARACTER.test(segment) && !PARTICLE.test(segment));
      if (canBeInName && HAS_LETTER.test(segment) && !ONLY_HIRAGANA.test(segment)) {
        phrases.at(-1)!.push({ text: segment, key, spaceBefore, joined: false, common: isCommon });
      } else if (segment !== ' ') {
        phrases.push([]);
      }
      spaceBefore = segment === ' ';
    }
    return phrases;
  };
}

/** Words that are in every kind of text and never a term, by source language. */
const COMMON_WORDS: Record<string, string> = {
  en: `a about after all also an and any are aren't as at be been before but by can can't could
    couldn't did didn't do does doesn't don't each even every few for from get go got had hadn't has
    hasn't have haven't he he'd he'll her here here's he's him his how how's i i'd if i'll i'm in
    into is isn't it it'd it'll it's its i've just know let let's many may me more most must mustn't
    my need needn't no not now of off on once one only or other our out over own same she she'd
    she'll she's should shouldn't so some still such than that that'll that's the their them then
    there there'll there's these they they'd they'll they're they've think this those to too two
    until up us use very was wasn't we we'd we'll we're were weren't we've what what's when when's
    where where's which while who who's why why's will with without won't would wouldn't yes yet you
    you'd you'll your you're you've`,
  es: `a al algo algunas algunos ante antes así aún aunque cada casi como con cual cualquier
    cuando de del desde donde dos durante e el él ella ellos en entre era eres es esa ese eso
    esta está están estas este esto estos fue ha hacia han has hasta hay la las le les lo los más
    me menos mi mientras mis mucho muchos muy nada ni no nos nosotros o otra otras otro otros
    para pero poco por porque pues puede pueden puedes que qué quien se sea según ser será si sí
    sido sin sobre solo son soy su sus tal también tan tanto te ti tiene tienes toda todas todo
    todos tras tu tú tus un una uno unos usa usted vez y ya yo`,
  fr: `a à afin ai alors après as au aucun aussi autre autres aux avant avec avez avoir bien car
    ce cela celui ces cet cette ceux chaque ci comme comment dans de déjà depuis des
    deux dès donc du elle elles en encore entre es est et été êtes être eux fait faut il ils
    je la là le les leur leurs lors lorsque lui ma mais me même mes moi moins mon ne
    ni non nos notre nous on ont ou où par pas pendant peu peut peuvent peux plus pour pourquoi
    pouvez puis quand que quel quelle qui quoi sa sans se sera ses seul seulement si son
    sont sous sur ta te tes toi ton toujours tous tout toute toutes très trop tu un une vers
    voici vos votre vous y`,
  de: `ab aber alle allem allen aller alles als also am an auch auf aus außerdem bei beim bereits
    bin bis bist da dabei dafür damit dann darf das dass davon dazu dein deine deinem deinen
    deiner dem den denn der des dich die dies diese diesem diesen dieser dieses dir doch du durch
    ein eine einem einen einer eines er es etwas euch euer für gegen gibt habe haben hast hat
    hier ich ihm ihn ihnen ihr ihre ihren im immer in ins ist ja jede jedem jeden jeder jedes
    jetzt kann kannst kein keine keinen können mehr mein meine mich mir mit muss müssen musst
    nach nicht nichts noch nun nur ob oder ohne schon sehr sein seine seinen seit sich sie sind
    so sobald sollte über um und uns unser unter viel viele vom von vor war warum was weil weiter
    wenn wer werden wie wieder wir wird wirst wo wurde wurden zu zum zur zwei zwischen`,
  it: `a ad agli ai al alcune alcuni alla alle allo altra altre altri altro anche ancora che
    chi ci ciò come con cosa così cui da dagli dai dal dalla dalle degli dei del dell della delle
    dello di dopo dove due e è ed era essere fa fino fra gli già ha hai hanno ho i il in io la le
    lei li lo loro lui ma me meno mentre mi mia mio molti molto ne negli nei nel nella nelle
    nessun no noi non nostro o ogni oppure ora per perché però più poi poiché possono prima può
    puoi qualsiasi quando quanto quella quelle quelli quello questa queste questi questo qui
    quindi sarà se sei sempre senza si sì sia siamo solo sono sotto sta stai stata stato su sua
    sue sugli sui sul sulla sulle suo te ti tra troppo tu tua tue tuo tuoi tutta tutte tutti
    tutto un una uno usa vi voi vostro`,
  'pt-br': `a à agora ainda algo alguma algumas alguns ante antes ao aos apenas após aqui as às
    assim até cada com como da das de dela dele deles depois desde deste do dois dos durante e é
    ela ele eles em enquanto então entre era essa esse esta está estão estar este eu foi for há
    isso isto já lhe mais mas me menos mesmo meu minha muito muitos na não nas nem nenhum no nos
    nós nosso num numa o onde os ou outra outras outro outros para pela pelas pelo pelos pode
    podem por porque pouco qual qualquer quando que quem se sem sempre ser será serão seu seus só
    sobre sua suas também tão te tem têm ter teu toda todas todo todos tu tudo um uma umas uns
    use vai vários você vocês`,
  ru: `а без более будет будете будут бы был была были было быть в вам вами вас ваш ваша ваше
    ваши весь во вот все всё всего всех вы где да даже два для до его ее её ей если есть еще ещё
    же за и из или им их к каждая каждого каждой каждую каждые каждый как какой когда которая
    которые который кто ли либо лишь между меня мне много могут может можете можно мой моя мы на
    над нам нас наш не него нее неё нельзя нет них ни но ну нужно о об один одна одну он она они
    оно от очень перед по под пока после потом поэтому при про раз с сам свои свой своих свою
    себя сейчас со снова так также такой там тебе тебя тем теперь то тобой того тоже только том
    тот ты у уже чем через что чтобы эта эти это этого этой этом этот эту я`,
  tr: `acaba ama ancak artık asla aynı ayrıca az bana bazı belki ben beni benim beri bile bir
    biraz biri birkaç birçok biz bizim bu buna bunlar bunu bunun burada böyle çok çünkü da daha
    de defa değil diğer diye dolayı en et etmek evet fakat fazla gibi göre hala hangi hatta hayır
    hem henüz hep hepsi her herhangi hiç için iki ile ise iyi kadar karşı kendi kez ki kim mı mi
    mu mü nasıl ne neden nerede o olabilir olan olarak oldu olduğu olur olursa on ona onlar onu
    onun orada oysa önce rağmen sadece sana sen seni senin siz sizin son sonra şey şimdi şu
    tarafından tek tekrar tüm üzere üzerinde var ve veya ya yalnızca yani yeni yerine yine yok
    yoksa yüzden zaman zaten`,
  id: `ada adalah agar akan aku anda antara apa apakah atas atau bagi bahwa banyak baru beberapa
    begitu belum bila bisa boleh bukan dalam dan dapat dari daripada dengan di dia hanya harus
    hingga ini itu jadi jangan jika juga kali kami kamu karena ke kepada ketika kita lagi lain
    lalu lebih maka masih melalui menjadi mereka mungkin namun nya oleh pada para paling per
    perlu pernah pula saat saja sama sambil sampai sana sangat satu saya se sebagai sebelum
    sebuah secara sedang sejak sekarang selalu selama semua sendiri seperti serta sesuatu setelah
    setiap siapa sini suatu sudah tak tanpa tapi telah tentang terhadap tersebut tetap tetapi
    tiap tidak untuk ya yaitu yang`,
  vi: `ai anh bạn bao bất bằng bị bởi cả các cái cần càng chỉ chị cho chưa chúng có con còn của
    cùng cũng do dù đã đang đây để đến đều đi điều đó đôi được em gì hai hãy hay hết họ hoặc hơn
    khác khi không kỳ là lại lên lúc mà mình mỗi mọi một mới nào này nên nếu ngay nó nơi nữa
    những như nhưng nhất nhiều ở phải qua quá ra rằng rất rồi sau sẽ số ta tại tất thành theo
    thêm thể thế thì tôi trên trong trước từ từng và vào vẫn vậy về vì với vừa xin xuống`,
  th: `กว่า ก่อน กัน กับ การ กำลัง ก็ ก็ได้ ขณะ ของ ขอ ขึ้น ครั้ง ความ คือ คุณ จน จะ จาก จึง ฉัน
    ซึ่ง ด้วย ดัง เดียว ได้ ตัว ตาม ต่อ ต้อง แต่ แต่ละ ถูก ถ้า ถึง ทั้ง ทั้งหมด ทำ ที่ ทุก ทุกๆ
    เท่านั้น นอกจาก นั้น นำ นี้ เนื่องจาก ใน บน บาง แบบ ใบ ไป ผู้ เป็น เพราะ เพียง เพื่อ มัน มา
    มาก มี เมื่อ ไม่ ไม่มี ยัง ราย เรา เรื่อง ลง และ แล้ว ว่า ส่วน สามารถ สำหรับ สิ่ง หนึ่ง หรือ
    หลัง หลาย หาก เหล่า ให้ ใหม่ อย่า อย่าง อยู่ ออก อาจ อีก เอง ใด`,
  ko: `가 각 같은 개 거나 것 게 그 그리고 까지 나 나의 내 너 네 는 다른 다시 당신 당신의 대한 더
    도 된 될 두 들 등 따라 따라서 때 때문에 또는 를 로 만 많은 매 모두 모든 및 번 부터 분 뿐 수
    시 않는 않습니다 않을 없는 없습니다 없음 에 에서 여러 예 와 우리 위한 위해 으로 은 을 의 이
    이것 이미 일부 있는 있습니다 있으며 있으므로 저 전 점 제 주세요 중 지금 초 하나 하는 하지만
    한 한번 할 함께 합니다 해당 현재 후`,
  ja: `一 二 下 上 中 以上 以下 位 体 何 個 全 全て 前 各 同じ 回 場合 多く 度 彼 後 方 日 時 様
    次 数 時間 私 者 自分 間 際 内 用 目 約 等`,
  'zh-hans': `一 一个 一些 一次 一种 一起 上 下 不 不会 不是 不能 与 且 两 个 中 为 为了 之 也 了
    于 些 什么 今 从 他 他们 以 以及 们 会 但 但是 位 低于 你 你们 你的 使 使用 便 倍 做 其 其他
    再 几 出 到 则 前 又 及 双 只 只能 只有 可 可以 可能 各 同 同时 后 向 吗 吧 否 呢 和 啊 因为
    因此 在 地 均 多 大 太 她 好 如 如果 它 它们 对 将 小 就 已 已经 并 并且 应 当 当前 很 得 您
    您的 我 我们 我的 或 或者 所 所有 才 把 按 接 无 时 是 是否 更 最 有 来 某 某些 次 此 此时 每
    每个 每次 比 没 没有 点 然后 现在 由 由于 的 的话 着 种 第 等 给 而 能 能够 自 自己 若 虽然
    被 让 该 请 谁 起 较 达 过 还 还是 这 这个 这些 这里 进行 通过 那 那些 都 里 随 随着 需 需要
    非 高于`,
  'zh-hant': `一 一個 一些 一次 一種 一起 上 下 不 不會 不是 不能 與 且 兩 個 中 為 為了 之 也 了
    於 些 什麼 今 從 他 他們 以 以及 們 會 但 但是 位 低於 你 你們 你的 使 使用 便 倍 做 其 其他
    再 幾 出 到 則 前 又 及 雙 只 只能 只有 可 可以 可能 可能會 各 同 同時 後 向 嗎 吧 否 呢 和
    啊 因為 因此 在 地 均 多 大 太 她 好 如 如果 它 它們 對 將 小 就 已 已經 並 並且 應 當 當前
    很 得 您 您的 我 我們 我的 或 或者 所 所有 才 把 按 接 無 時 是 是否 更 最 有 來 某 某些 次
    此 此時 每 每個 每次 比 沒 沒有 點 然後 現在 由 由於 的 的話 著 種 第 等 給 而 能 能夠 自
    自己 若 雖然 被 讓 該 請 誰 起 較 達 過 還 還是 這 這個 這些 這裡 進行 通過 那 那些 都 裡 隨
    隨著 需 需要 非 高於`,
};
