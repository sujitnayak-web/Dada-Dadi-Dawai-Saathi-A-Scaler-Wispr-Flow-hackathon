#!/usr/bin/env python3
"""Run:  python ml/generate_data.py && python ml/train.py [--per-language]
Validation split is grouped by template_id (no shared templates between train and validation).
Validation numbers are on SYNTHETIC text from the same generator: optimistic, NOT real-speech accuracy.
C is tuned on that validation split only; the exported model is refit on all data."""
import argparse, json, sys
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import GroupShuffleSplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from generate_data import normalise  # same normalisation as documented in README

CLASSES = ["yes", "not_yet", "unclear", "medical_question"]
C_GRID = [0.3, 1, 3, 10, 30]
SEED = 20240611


def make_vec():
    return TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), lowercase=True,
                           sublinear_tf=False, norm="l2", min_df=2)


def fit(texts, y, C):
    v = make_vec()
    X = v.fit_transform(texts)
    clf = LogisticRegression(C=C, class_weight="balanced", max_iter=3000, random_state=SEED)  # multinomial (lbfgs)
    clf.fit(X, y)
    assert list(clf.classes_) == [0, 1, 2, 3]
    return v, clf


def export(v, clf, path, language_specific):
    vocab = {t: int(i) for t, i in sorted(v.vocabulary_.items(), key=lambda kv: kv[1])}
    idf = [round(float(x), 6) for x in v.idf_]
    coef = [[round(float(x), 6) for x in row] for row in clf.coef_]
    inter = [round(float(x), 6) for x in clf.intercept_]
    assert len(vocab) == len(idf) == len(coef[0]) and len(coef) == len(CLASSES) == len(inter)
    assert list(vocab.values()) == list(range(len(vocab)))
    model = {"ngram_range": [2, 4], "vocab": vocab, "idf": idf, "classes": CLASSES,
             "coef": coef, "intercept": inter, "language_specific": language_specific}
    Path(path).write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    json.loads(Path(path).read_text(encoding="utf-8"))  # valid JSON check
    print(f"exported {path}  vocab={len(vocab)}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(HERE / "synthetic_data.csv"))
    ap.add_argument("--per-language", action="store_true")
    a = ap.parse_args()

    df = pd.read_csv(a.data, dtype=str, keep_default_na=False)
    df["text"] = df["text"].map(normalise)
    df = df[df.text.str.len() > 0].reset_index(drop=True)
    df["y"] = df["label"].map({c: i for i, c in enumerate(CLASSES)})
    assert df.y.notna().all(), "unknown label in CSV"
    df["y"] = df.y.astype(int)
    assert set(df.y) == {0, 1, 2, 3}, "all four classes must be present"

    tr, va = next(GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED).split(df, groups=df.template_id))
    dtr, dva = df.iloc[tr], df.iloc[va]
    print(f"train={len(dtr)} val={len(dva)} (grouped by template_id)")

    best = None
    for C in C_GRID:
        v, clf = fit(dtr.text, dtr.y, C)
        acc = float((clf.predict(v.transform(dva.text)) == dva.y).mean())
        print(f"C={C:<5} val_acc={acc:.4f}")
        if best is None or acc > best[0]:
            best = (acc, C, v, clf)
    acc, C, v, clf = best
    print(f"\nbest C={C}  overall val acc={acc:.4f}  (synthetic text only; optimistic)")
    pred = clf.predict(v.transform(dva.text))
    print("\nper-language validation accuracy:")
    for lang, g in dva.assign(pred=pred).groupby("language"):
        print(f"  {lang}: {(g.pred == g.y).mean():.4f}  (n={len(g)})")
    print("\nconfusion matrix (rows=true, cols=pred):")
    print(pd.DataFrame(confusion_matrix(dva.y, pred, labels=[0, 1, 2, 3]), index=CLASSES, columns=CLASSES))

    v, clf = fit(df.text, df.y, C)   # final refit on all data
    export(v, clf, HERE / "model.json", False)

    rng = np.random.RandomState(SEED)
    idx = rng.choice(len(df), size=min(15, len(df)), replace=False)
    samples = [{"text": df.text[i], "probs": dict(zip(CLASSES, [round(float(p), 6) for p in
                clf.predict_proba(v.transform([df.text[i]]))[0]]))} for i in idx]
    (HERE / "parity_samples.json").write_text(json.dumps(samples, ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote ml/parity_samples.json (sklearn reference probabilities for JS vectoriser parity test)")

    if a.per_language:
        for lang, g in df.groupby("language"):
            if g.y.nunique() < 4:
                print(f"skip {lang}: not all 4 classes"); continue
            try:
                lv, lc = fit(g.text, g.y, C)
                export(lv, lc, HERE / f"model_{lang}.json", True)
            except ValueError as e:
                print(f"skip {lang}: {e}")


if __name__ == "__main__":
    main()