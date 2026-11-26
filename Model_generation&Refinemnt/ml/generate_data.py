#!/usr/bin/env python3
"""Builds ml/synthetic_data.csv from the lexicons.  Run: python ml/generate_data.py
Columns: text, language, label, variant_type, template_id (extra column, used only for the grouped split).
Labels are the 4 intents: yes, not_yet, unclear, medical_question.  Lexicon label "no" -> not_yet.
Texts equal to any eval/testset.json transcript are EXCLUDED (the test set is never copied into training)."""
import csv, hashlib, json, random, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEX, SHARED = ROOT / "lexicons", ROOT / "lexicons" / "shared"
LANGS = ["hi", "od", "gu", "mr", "ta", "te", "bn", "kn", "ml", "pa", "en"]
SEED = 20240611
TARGET = {"yes": 90, "not_yet": 100, "unclear": 70, "medical_question": 80}  # 340 phrases per language
MIN_PER_LANG = 300
CONS = "bcdfghjklmnpqrstvwxz"
VOWELS = "aeiou"

# ---- own templates (English/Hindi only: thin for the other 9 languages, see README) ----
MED_TPL = {
    "en": ["can i skip {m}", "can i take two {m} together", "i feel dizzy after {m}", "is {m} safe with food",
           "i have chest pain what should i do", "can i stop {m}", "my head is spinning", "should i take {m} twice",
           "i have a headache after the tablet", "what is the dose of {m}", "can i take two tablets at once"],
    "hi": ["kya main {m} chhod sakta hoon", "chakkar aa raha hai", "{m} do baar le sakta hoon kya",
           "kya ek saath do goli le loon", "seene mein dard hai kya karun", "{m} khane se ulti ho rahi hai",
           "kya {m} band kar doon", "sar ghoom raha hai"],
    # added for the other nine languages (Roman + native; NOT native-speaker reviewed)
    "od": ["{m} na khaile kana hebo", "mo munda ghurauchhi", "{m} duita khaile chalibaki", "chhati ra byatha achhi ki kariba", "{m} bandha kari deba ki"],
    "gu": ["{m} na lauun to chalshe", "mane chakkar aave che", "{m} be vaar lai shakun", "chhati ma dukhe che su karu", "{m} bandh kari dauun"],
    "mr": ["{m} nahi ghetli tar chalel ka", "mala chakkar yet aahe", "{m} don vela gheu shakto ka", "chhatit dukhat aahe kay karu", "{m} band karu ka"],
    "ta": ["{m} saapidala na paravayillaya", "enakku thalai suthuthu", "{m} rendu thadava saapidalama", "nenju vali irukku enna seyyanum", "{m} nirutthalama"],
    "te": ["{m} veyyakapothe emavuthundi", "naaku tala tirugutondi", "{m} renddu saarlu veyocha", "chaati noppi undi em cheyali", "{m} aapeyocha"],
    "bn": ["{m} na khele ki hobe", "amar matha ghurche", "{m} dubar khete pari ki", "buke byatha korche ki korbo", "{m} bondho kore debo ki"],
    "kn": ["{m} togollade iddare enaguthe", "nanage talebisi barutte", "{m} eradu sala togobahuda", "ede novu ide enu madali", "{m} nillisabahuda"],
    "ml": ["{m} kazhichillenkil enthaakum", "enikku thala chuttunnu", "{m} randu thavana kazhikkamo", "nenjil vedana und enthu cheyyum", "{m} nirthamo"],
    "pa": ["{m} na khava te ki hovega", "mainu chakkar aa rahe ne", "{m} do vaar kha sakda haan", "chhati vich dard hai ki karan", "{m} band kar daan"],
}
CONTRAST = ["but not the {m} one", "but not the bp one", "lekin {m} wali nahi", "par bp wali nahi li",
            "magar {m} nahi li", "but i did not take {m}"]
UNREL = {"en": ["what time is it", "who is this", "i do not know", "maybe", "wait", "hello", "later today maybe i think"],
         "hi": ["kya time hua", "kaun hai", "pata nahi", "shayad", "ruko", "hello ji", "kya bola"],
         "od": ["kete bajila", "ke achhi", "mu jane ni", "bodhahue", "aschha"], "gu": ["ketla vagya", "kon che", "khabar nathi", "kadach", "ubho rahejo"],
         "mr": ["kiti vajle", "kon aahe", "mala mahit nahi", "kadachit", "thamba"], "ta": ["ennanga neram", "yaaru ithu", "theriyala", "oruvela", "konjam irunga"],
         "te": ["time entha", "evaru", "teliyadu", "bahusha", "aagandi"], "bn": ["koto baje", "ke ota", "jani na", "hoyto", "dara o"],
         "kn": ["eshtu ghante", "yaaru", "gottilla", "bahusha", "ondu nimisha"], "ml": ["samayam ethra", "aaranu", "ariyilla", "orupakshe", "oru nimisham"],
         "pa": ["ki time hoya", "kaun hai", "pata nahi", "shayad", "ruko"]}
BASE_YES = ["Y", "Y TK", "TK Y", "Y M", "M TK", "Y M TK", "Y Y TK"]
BASE_NY = ["NY", "NO", "NO TK", "NY TK", "NY M", "NO M"]
BASE_NEG = ["TK NEG", "NEG TK", "NEG M TK", "M TK NEG", "NO TK NEG"]
BASE_UNCLEAR = ["F", "F F", "G", "G F", "F G", "M", "M F", "U", "U F"]
BASE_CONTRAST = ["Y CT", "Y TK CT", "Y M CT", "Y NO", "Y TK NO"]
VT_W = {  # (variant_type, weight)
    "yes": [("clean", .3), ("mixed_hindi", .15), ("mixed_english", .15), ("noisy", .4)],
    "not_yet": [("clean", .2), ("negation", .3), ("mixed_hindi", .1), ("mixed_english", .1), ("noisy", .3)],
    "unclear": [("clean", .3), ("contrast", .3), ("mixed_hindi", .1), ("mixed_english", .1), ("noisy", .2)],
    "medical_question": [("medical", .45), ("mixed_hindi", .15), ("mixed_english", .15), ("noisy", .25)],
}


def normalise(text):
    """NFC, lowercase, whitespace->space, punctuation/symbols (P*, S*) -> space, other control/format (C*) removed,
    collapse spaces.  Combining marks (M*) are KEPT (matras).  JS twin: see README."""
    t = unicodedata.normalize("NFC", text or "").lower()
    out = []
    for ch in t:
        if ch.isspace():
            out.append(" ")
            continue
        c = unicodedata.category(ch)[0]
        if c in "PS":
            out.append(" ")
        elif c == "C":
            continue
        else:
            out.append(ch)
    return unicodedata.normalize("NFC", " ".join("".join(out).split()))


def load(p, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError) as e:
        print(f"WARN cannot load {p}: {e}", file=sys.stderr)
        return default


NAME_KEYS = {"name", "names", "aliases", "variants", "text", "roman", "native", "spoken", "forms", "transliterations"}


def names(obj):
    """Defensive string extraction from unknown shared-file shapes."""
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, list):
        for v in obj:
            yield from names(v)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if k in NAME_KEYS or (isinstance(v, (list, dict)) and k not in ("language", "type", "note")):
                yield from names(v)


def for_lang(obj, lang):
    if isinstance(obj, dict) and lang in obj:
        return obj[lang]
    if isinstance(obj, list) and obj and all(isinstance(x, dict) and "language" in x for x in obj):
        return [x for x in obj if x.get("language") in (lang, "all", "*")]
    return obj


def lexicon(lang):
    d = load(LEX / f"{lang}.json", {"entries": []})
    by = {}
    for e in d.get("entries", []):
        t = normalise(e.get("text", ""))
        if t:
            by.setdefault(e.get("label"), set()).add(t)
    return {k: sorted(v) for k, v in by.items()}


def medicine_list():
    m = sorted({normalise(x) for x in names(load(SHARED / "medicines.json", [])) if normalise(x)})
    return m or ["amlodipine", "bp tablet", "bp ki goli"]


class Gen:
    def __init__(self, lang, lex, hi, en, meds, fillers, examples, rng):
        self.l, self.rng, self.hi, self.en, self.meds, self.examples = lang, rng, hi, en, meds, examples
        self.fillers = sorted(set(lex.get("filler", [])) | set(fillers))
        self.pools = {"Y": lex.get("yes", []), "NO": lex.get("no", []), "NY": lex.get("not_yet", []),
                      "NEG": lex.get("negator", []), "TK": lex.get("taken", []), "QC": lex.get("question_cue", []),
                      "F": self.fillers, "M": meds, "U": UNREL.get(lang, [])}

    def pick(self, k):
        r = self.rng
        if k == "G":
            return " ".join("".join(r.choice(CONS) for _ in range(r.randint(3, 6))) for _ in range(r.randint(1, 3))), "<G>"
        if k == "CT":
            return r.choice(CONTRAST).format(m=r.choice(self.meds)), "<CT>"
        pool = self.pools.get(k)
        if not pool:
            return None
        w = r.choice(pool)
        return w, ("<M>" if k == "M" else w)

    def fill(self, tpl):
        ws, ks = [], []
        for k in tpl.split():
            p = self.pick(k)
            if p is None:
                return None
            ws.append(p[0]); ks.append(p[1])
        return " ".join(ws), tpl + "|" + " ".join(ks)

    def medical_base(self):
        r = self.rng
        opts = ["qc"] + (["ex"] if self.examples else []) + (["tpl"] if self.l in MED_TPL else [])
        c = r.choice(opts)
        if c == "ex":
            e = r.choice(self.examples); return e, "ex|" + e
        if c == "tpl":
            t = r.choice(MED_TPL[self.l]); return t.format(m=r.choice(self.meds)), "tpl|" + t
        return self.fill(r.choice(["QC M", "M QC", "QC", "QC QC M"]))

    def noise(self, text):
        r, out = self.rng, []
        for w in text.split():
            x = r.random()
            if w.isascii() and len(w) > 3 and x < .35:          # dropped vowels
                w = "".join(c for c in w if not (c in VOWELS and r.random() < .6)) or w
            elif w.isascii() and x < .5:                          # repeated letter
                i = r.randrange(len(w)); w = w[:i + 1] + w[i] + w[i + 1:]
            elif x < .6 and len(w) > 3:                           # ASR-style split / wrong spacing
                i = r.randrange(2, len(w) - 1)
                if unicodedata.category(w[i])[0] != "M":
                    out.append(w[:i]); w = w[i:]
            out.append(w)
        if len(out) > 1 and r.random() < .3:                      # ASR-style merge
            i = r.randrange(len(out) - 1); out[i:i + 2] = [out[i] + out[i + 1]]
        if self.fillers and r.random() < .4:                      # random filler
            out.insert(r.randrange(len(out) + 1), r.choice(self.fillers))
        return " ".join(out)

    def mix_word(self, src, label):
        keys = {"yes": ["yes", "taken"], "not_yet": ["not_yet", "no"], "unclear": ["filler"],
                "medical_question": ["question_cue"]}[label]
        pool = [w for k in keys for w in src.get(k, [])]
        return self.rng.choice(pool) if pool else None

    def variant(self, base, label, vt):
        if vt in ("mixed_hindi", "mixed_english"):
            if (vt == "mixed_hindi" and self.l == "hi") or (vt == "mixed_english" and self.l == "en"):
                return None
            w = self.mix_word(self.hi if vt == "mixed_hindi" else self.en, label)
            if not w:
                return None
            return f"{w} {base}" if self.rng.random() < .5 else f"{base} {w}"
        return self.noise(base) if vt == "noisy" else base

    def make(self, label, vt):
        r = self.rng
        if label == "yes":
            b = self.fill(r.choice(BASE_YES))
        elif label == "not_yet":
            neg = vt == "negation" or (vt == "noisy" and r.random() < .5)
            b = self.fill(r.choice(BASE_NEG if neg else BASE_NY))
        elif label == "unclear":
            con = vt == "contrast" or (vt == "noisy" and r.random() < .4)
            b = self.fill(r.choice(BASE_CONTRAST if con else BASE_UNCLEAR))
        else:
            b = self.medical_base()
        if not b:
            return None
        t = self.variant(b[0], label, vt)
        return (t, b[1]) if t else None


def main():
    meds = medicine_list()
    fillers_all = load(SHARED / "fillers.json", [])
    patterns = load(SHARED / "medical_patterns.json", [])
    tests = load(ROOT / "eval" / "testset.json", [])
    holdout = load(ROOT / "eval" / "holdout.json", [])   # the held-out set is never used for training either
    test_set = {normalise(t.get("transcript", "")) for t in tests + holdout}
    hi, en = lexicon("hi"), lexicon("en")
    rows, conflicts = [], set()
    for lang in LANGS:
        rng = random.Random(f"{SEED}-{lang}")
        lex = lexicon(lang)
        fl = [normalise(x) for x in names(for_lang(fillers_all, lang)) if normalise(x)]
        ex = sorted({normalise(p["example"]) for p in patterns
                     if isinstance(p, dict) and p.get("language") in (lang, "all", "*") and p.get("example")})
        g = Gen(lang, lex, hi, en, meds, fl, ex, rng)
        first, n_lang = {}, 0
        for label, target in TARGET.items():
            got, attempts = 0, 0
            vts, ws = zip(*VT_W[label])
            while got < target and attempts < target * 80:
                attempts += 1
                vt = rng.choices(vts, ws)[0]
                made = g.make(label, vt)
                if not made:
                    continue
                n = normalise(made[0])
                if len(n) < 2 or n in test_set:
                    continue
                if n in first:
                    if first[n] != label:
                        conflicts.add((lang, n))
                    continue
                first[n] = label
                tid = hashlib.sha1(f"{lang}|{label}|{made[1]}".encode()).hexdigest()[:12]
                rows.append((n, lang, label, vt, tid)); got += 1
            n_lang += got
        if n_lang < MIN_PER_LANG:
            print(f"WARN {lang}: only {n_lang} unique phrases (< {MIN_PER_LANG}); lexicon too thin", file=sys.stderr)
    rows = [r for r in rows if (r[1], r[0]) not in conflicts]
    with open(ROOT / "ml" / "synthetic_data.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f); w.writerow(["text", "language", "label", "variant_type", "template_id"]); w.writerows(rows)
    print(f"wrote {len(rows)} rows; dropped {len(conflicts)} label-conflicting texts; medicines={len(meds)}")
    for lang in LANGS:
        c = {}
        for r in rows:
            if r[1] == lang:
                c[r[2]] = c.get(r[2], 0) + 1
        print(lang, sum(c.values()), c)


if __name__ == "__main__":
    main()