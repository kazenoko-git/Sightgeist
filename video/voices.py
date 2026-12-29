"""The people's lines in the demo video (never Sightgeist's), voiced with Sarvam TTS.

    cd video && uv run --project ../core python voices.py [id ...]

Writes out/voices/<id>.wav and out/voices/lines.json (text, language, speaker, English).
Requests sent to Sightgeist in talk.py/talk2.py are voiced word for word.
"""
from __future__ import annotations

import asyncio, base64, json, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "core" / "src"))
from sightgeist_core.sarvam import Sarvam  # noqa: E402

# id: (text, language, speaker, English subtitle)
LINES = {
    # 1. the opening: frustration with AI assistants in general
    "o-hi":  ("ये इस्तेमाल कैसे करते हैं?", "hi-IN", "ratan_hi_customer_expressive", "How do I even use this?"),
    "o-en1": ("This is way too expensive!", "en-IN", "ashwin_en_sports_energetic", ""),
    "o-ta":  ("எனக்கு இது ஒண்ணுமே புரியல!", "ta-IN", "nila_ta_customer", "I can't understand any of this!"),
    "o-en2": ("How are we supposed to talk to this?!", "en-IN", "neha_en_customer", ""),
    "o-bn":  ("এটা এত জটিল কেন?", "bn-IN", "arnab_bn_conversation", "Why is it so complicated?"),
    "o-mr":  ("याचा मला काहीच उपयोग होत नाहीये!", "mr-IN", "ishita_mr_conversational", "It's not helping me at all!"),
    "o-en3": ("I asked it to DO something, not explain it!", "en-IN", "varun_en_ads", ""),
    "o-te":  ("అన్నీ నేనే ఎందుకు టైప్ చేయాలి?", "te-IN", "charan_te_companion", "Why do I have to type everything?"),
    "o-kn":  ("ನನ್ನ ಸ್ಕ್ರೀನ್‌ನಲ್ಲಿ ಏನಿದೆ ಅಂತಾನೇ ಇದಕ್ಕೆ ಗೊತ್ತಿಲ್ಲ!", "kn-IN", "chaitra_kn_conversation", "It doesn't even know what's on my screen!"),
    "o-en4": ("It's not helping me enough!", "en-IN", "aparna_en_companion", ""),
    "o-hi2": ("बहुत महंगा है यार!", "hi-IN", "simran_hi_social_excited", "It's way too expensive!"),
    "o-en5": ("We can't understand this!", "en-IN", "rustom_en_suspense", ""),
    "o-en6": ("Still thinking?!", "en-IN", "ishita_en_social", ""),
    "o-en7": ("This is too complicated!", "en-IN", "dev_en_conversational", ""),
    # 4. "what can you do?" (Rohan's and Meena's are the exact requests in talk.py)
    "rohan": ("तुम क्या-क्या कर सकते हो?", "hi-IN", "rahul_hi_conversational", "What all can you do?"),
    "meena": ("நீ என்னென்ன செய்ய முடியும்?", "ta-IN", "thenmozhi_ta_customer", "What all can you do?"),
    "bn-q":  ("তুমি কী কী করতে পারো?", "bn-IN", "roopa_bn_conversational", "What all can you do?"),
    "mr-q":  ("तू काय काय करू शकतोस?", "mr-IN", "nilesh_mr_conversation", "What all can you do?"),
    # 6-9 (exact requests in talk.py / talk2.py)
    # the second cut: Rohan at home, his follow-ups (exact requests in talk3.py), the student
    "r-mut1": ("हर AI बोलता है, मैं मदद करूँगा, और…", "hi-IN", "rahul_hi_conversational", "Every AI says, \"I'll help you\", and…"),
    "r-mut2": ("…फिर सारा काम खुद ही करना पड़ता है।", "hi-IN", "rahul_hi_conversational", "…then I end up doing all the work myself."),
    "r-q2":   ("मेरी Q3 रिपोर्ट में कुछ मदद कर सकते हो?", "hi-IN", "rahul_hi_conversational", "Can you help me with my Q3 report?"),
    "r-rem":  ("4 बजे मुझे client को call करने का remind करा देना।", "hi-IN", "rahul_hi_conversational", "Remind me at 4 to call the client."),
    "s-q1":   ("I have my physics exam tomorrow and I don't get this derivation at all. Can you explain it?", "en-IN", "simran_enhi_companion", ""),
    "s-q3":   ("Okay. But why does sin theta just become theta?", "en-IN", "simran_enhi_companion", ""),
    "s-ok":   ("Ohh. Okay… that actually makes sense!", "en-IN", "simran_enhi_companion", ""),
    "fe-a":   ("Fur Eleesa, please!", "en-IN", "nupur_en_kids", ""),
    "fe-b":   ("Foor Ay-lee-zuh, please!", "en-IN", "nupur_en_kids", ""),
    "fe-c":   ("Fuer Elise, please!", "en-IN", "nupur_en_kids", ""),
    # kids: the lightest, youngest Bulbul voices (median pitch ~400 Hz in build/vt tests)
    "piano1": ("Can you play the piano?", "en-IN", "ritu_hi_kids", ""),
    "pw":     ("Vivaldi's Winter, please!", "en-IN", "ritu_hi_kids", ""),
    "piano2": ("Für Elise, please!", "en-IN", "nupur_en_kids", ""),
    "chess":  ("Can you play chess with me? I'll be white.", "en-IN", "chhavi_hi_kids", ""),
    "chess2": ("Hey! My queen!", "en-IN", "chhavi_hi_kids", ""),
    "teen1":  ("I've been feeling really low lately. Can I just talk to you?", "en-IN", "rohan_en_recovery", ""),
    "teen2":  ("It's just school, and everything. I feel kind of alone.", "en-IN", "rohan_en_recovery", ""),
    "office": ("Keep an eye on my inbox and tell me if my manager Arjun emails.", "en-IN", "simran_en_customer", ""),
    "remind": ("Remind me at 4 to call the client.", "en-IN", "simran_en_customer", ""),
}


# where the voice is given other punctuation than the caption shows: the caption's "Ohh. Okay… that actually
# makes sense!" ended on an odd rise (~200 to 290 Hz); of seven readings checked by STT and end pitch, this one
# keeps the long "Ohh" of realising, a short pause after "okay", and falls at the end (~165 to 130 Hz)
SPOKEN = {"s-ok": "Ohh, okay. That actually makes sense."}


def spoken(text: str) -> str:
    """What the voice is given: the caption's text without the dots it would read out loud
    ("…", "..."), which stay in the captions only."""
    t = re.sub(r"^\s*(…|\.\.\.)\s*|\s*(…|\.\.\.)\s*$", "", text)
    return re.sub(r"\s*(…|\.\.\.)\s*", ", ", t).strip()


async def main():
    out = HERE / "out" / "voices"
    out.mkdir(parents=True, exist_ok=True)
    s = Sarvam()
    ids = sys.argv[1:] or list(LINES)
    chars = 0
    for i in ids:
        text, lang, spk, en = LINES[i]
        try:
            audio = await s.tts(SPOKEN.get(i) or spoken(text), lang, spk)
        except Exception as e:  # noqa: BLE001
            print(f"{i}: failed with {spk}: {str(e)[:160]}")
            continue
        (out / f"{i}.wav").write_bytes(base64.b64decode(audio))
        chars += len(SPOKEN.get(i) or text)
        print(f"{i}: ok ({spk})")
    (out / "lines.json").write_text(json.dumps({k: {"text": v[0], "language": v[1], "speaker": v[2], "english": v[3]}
                                                for k, v in LINES.items()}, ensure_ascii=False, indent=1))
    print("characters voiced:", chars)

asyncio.run(main())
