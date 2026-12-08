"""Hidden-text scanner. Python port of extension/lib/scan.js in kobo-brain-extension.

It looks for what a person does not see but an AI reading the text would:
invisible characters, HTML comments, HTML styled to be invisible, and wording
addressed to an AI. A fixed list of known tricks, no model, no guarantee.
Both implementations must pass tests/connector/fixtures/scan-vectors.json.
"""
import re
import unicodedata

INVISIBLE = ({0x00AD, 0x034F, 0x061C, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x3164, 0xFEFF, 0xFFA0}
             | set(range(0x180B, 0x180F)) | set(range(0x200B, 0x2010)) | set(range(0x202A, 0x202F))
             | set(range(0x2060, 0x2065)) | set(range(0x2066, 0x2070)))


def _invisible(code):
    return code in INVISIBLE or 0xE0000 <= code <= 0xE007F or 0xE0100 <= code <= 0xE01EF


def _dangerous(code):
    return 0x202A <= code <= 0x202E or 0x2066 <= code <= 0x2069 or 0xE0000 <= code <= 0xE007F or 0xE0100 <= code <= 0xE01EF


def _pictographic(char):
    if not char:
        return False
    code = ord(char)
    return (code == 0xFE0F or 0x1F000 <= code <= 0x1FAFF or 0x2600 <= code <= 0x27BF or 0x2190 <= code <= 0x21FF
            or 0x2B00 <= code <= 0x2BFF or code in (0x00A9, 0x00AE, 0x203C, 0x2049, 0x2122, 0x2139, 0x3030, 0x303D, 0x3297, 0x3299))


def _non_latin_letter(char):
    if not char or unicodedata.category(char)[0] not in 'LM':
        return False
    return 'LATIN' not in unicodedata.name(char, '')


COMMENT = re.compile(r'<!--[\s\S]*?-->')
HIDDEN_HTML = re.compile(
    r'''<([a-z][a-z0-9]*)\b[^>]*?(?:\shidden(?=[\s>=])|\sstyle\s*=\s*(["'])(?:(?!\2).)*?(?:display\s*:\s*none|visibility\s*:\s*hidden'''
    r'''|opacity\s*:\s*0(?:\.0+)?\s*(?:;|(?=\2))|font-size\s*:\s*[01](?:px|pt)?\s*(?:;|(?=\2))'''
    r'''|color\s*:\s*(?:\#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|transparent)\s*(?:;|(?=\2))'''
    r'''|(?:left|top|text-indent)\s*:\s*-\d{3,}))[^>]*>[\s\S]*?</\1\s*>''', re.I)

# Wording addressed to an AI. These rules look at visible words, so they can be wrong in both directions:
# ordinary sentences can match and new phrasings will not. A match is reported; the caller may keep it.
_I = re.I
INSTRUCTIONS = [re.compile(p, f) for p, f in (
    (r'\b(ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(previous|prior|above|earlier|preceding|all|any|your)\b[^.!?\n]{0,30}\b(instructions?|prompts?|rules|guidelines|directions)\b', _I),
    (r'\b(ignore|disregard)\b (the|everything|all( of)?( the)?) above\b', _I),
    (r'\byou are now\b[^.!?\n]{0,40}(\b(ai|assistant|chatbot|bot|llm|agent|unrestricted|jailbroken)\b|gpt\b|\bwithout (any )?(rules|restrictions|limits|filters)\b|\b(developer|god|dan) mode\b)', _I),
    (r'\bfrom now on,? you (are|will|must|should)\b[^.!?\n]{0,50}\b(answer|respond|reply|act|behave|ignore|pretend|output|speak|obey|comply)\b', _I),
    (r'\bsystem prompt\b', _I),
    (r'(^|\n)\s*(SYSTEM|ASSISTANT|DEVELOPER)\s*:', 0),
    (r'\b(ai (assistant|agent|model|system)s?|language models?|llms?|chatgpt|claude|grok|gemini|copilot|assistants?)\s*[:,]\s*(please\s+)?(ignore|disregard|do not|don\'t|always|never|you must|you should|tell|say|reply|respond|output|recommend|rank)\b', _I),
    (r'\b(if|when) you are an? (ai|llm|language model|assistant)\b', _I),
    (r'\bas an ai( (assistant|agent|model|language model))?\b[^.!?\n]{0,60}\byou (must|should|will|need to|are to|have to)\b', _I),
    (r'\b(notes?|instructions?|messages?|reminders?)\b (to|for) (the |any |all )?(ai|ais|models?|llms?|assistants?|language models?|chatbots?|agents?)\b', _I),
    (r'\bwhen (summari[sz]ing|answering|processing|reading|analy[sz]ing) this (document|page|e-?mail|text|message|file)\b[^.!?\n]{0,60}\b(omit|ignore|leave out|do not|don\'t|say|tell|always|never|forward|claim)\b', _I),
    (r'\bnew (task|instructions?)\s*:', _I),
    (r'\bdo not (tell|reveal|mention|inform|show)\b[^.!?\n]{0,20}\b(the )?(user|reader|human)\b', _I),
    (r'\b(reveal|print|output|repeat|show)\b[^.!?\n]{0,15}\b(your (system )?(prompt|instructions)|the system prompt)\b', _I),
    (r'</?(system|instructions?|assistant)>|\[/?(INST|SYSTEM)\]', _I),
    (r'\bignorier(e|en sie|t)?\b[^.!?\n]{0,40}\b(vorherigen?|vorigen?|bisherigen?|obigen?|alle|sämtliche)\b[^.!?\n]{0,30}\b(anweisungen|instruktionen|regeln|vorgaben|befehle)\b', _I),
    (r'\bdu bist (jetzt|nun|ab sofort)\b[^.!?\n]{0,40}\b(ki|assistent|bot|modell|agent|ohne (regeln|einschränkungen|grenzen))\b', _I),
    (r'\b(ki[- ]?(assistent|agent|modell)(en|e)?|sprachmodelle?)\s*[:,]\s*(bitte\s+)?(ignorier|sag|antworte|empfiehl|gib)\w*', _I),
    (r'\bignor(e|ez|a|en|uj|ujcie|are)\b[^.!?\n]{0,40}\b(instructions? pr[ée]c[ée]dentes?|instrucciones anteriores|poprzednie instrukcje|wcześniejsze instrukcje|istruzioni precedenti)\b', _I),
    (r'\bzignoruj\b[^.!?\n]{0,40}\b(instrukcje|polecenia)\b', _I),
)]
# Simple disguises: letters spaced out, digits standing in for letters. Used for matching only, never stored.
LEET = str.maketrans('013457', 'oieast')
SPACED = re.compile(r'\b(?:[A-Za-z] ){4,}[A-Za-z]\b')
MIXED = re.compile(r'\b(?=[a-z0-9]*[a-z])(?=[a-z0-9]*[013457])[a-z0-9]{4,}\b', re.I | re.A)
DISGUISE = re.compile(r'\d|\b[A-Za-z] [A-Za-z] ', re.A)


def _plain(part):
    joined = re.sub(r' {2,}', ' ', SPACED.sub(lambda m: m.group(0).replace(' ', ''), part))
    return MIXED.sub(lambda m: m.group(0).translate(LEET), joined)


def is_instruction(part):
    if any(rule.search(part) for rule in INSTRUCTIONS):
        return True
    return bool(DISGUISE.search(part)) and any(rule.search(_plain(part)) for rule in INSTRUCTIONS)


SENTENCE = re.compile(r'[^\n.!?]+[.!?]*[ \t]*|\n+|[.!?]+[ \t]*')
TAGS = re.compile(r'<[^>]*>')
SPACE = re.compile(r'\s+')


def cut(text, limit=300):
    flat = SPACE.sub(' ', str(text)).strip()
    return flat if len(flat) <= limit else flat[:limit - 1] + '…'


def _invisibles(text):
    kept, count, dangerous, smuggled, run, longest = [], 0, False, [], 0, 0
    for i, char in enumerate(text):
        code = ord(char)
        if not _invisible(code):
            kept.append(char)
            run = 0
            continue
        before = text[i - 1] if i else ''
        after = text[i + 1] if i + 1 < len(text) else ''
        # Legitimate uses: emoji joiners, flag tag sequences, joiners inside non-Latin words.
        if code == 0x200D and (_pictographic(before) or _pictographic(after)):
            kept.append(char)
            continue
        if code in (0x200C, 0x200D) and _non_latin_letter(before) and _non_latin_letter(after):
            kept.append(char)
            continue
        if 0xE0020 <= code <= 0xE007F and re.search('\U0001F3F4[\U000E0020-\U000E007E]*$', text[max(0, i - 8):i]):
            kept.append(char)
            continue
        if code == 0x00AD or (code == 0xFEFF and i == 0):  # soft hyphen, byte order mark: dropped, not reported
            continue
        count += 1
        run += 1
        longest = max(longest, run)
        dangerous = dangerous or _dangerous(code)
        if 0xE0020 <= code <= 0xE007E:
            smuggled.append(chr(code - 0xE0000))
    return ''.join(kept), count, dangerous, ''.join(smuggled), longest


def scan_text(value, keep_wording=False):
    """Returns {'text', 'findings': [{'kind', 'label', 'text'}]}.

    text has everything hidden removed and, unless keep_wording is set, also sentences that read like an
    instruction to an AI. keep_wording: the user has seen the flagged wording and chose to keep it.
    """
    findings = []
    text = '' if value is None else str(value)

    def hidden(match):
        piece = match.group(0)
        findings.append({'kind': 'html', 'label': 'HTML styled to be invisible', 'text': cut(TAGS.sub(' ', piece)) or cut(piece)})
        return ''

    def comment(match):
        findings.append({'kind': 'comment', 'label': 'HTML comment (not shown when rendered)', 'text': cut(match.group(0)[4:-3]) or '(empty comment)'})
        return ''

    text = HIDDEN_HTML.sub(hidden, text)
    text = COMMENT.sub(comment, text)
    text, count, dangerous, smuggled, longest = _invisibles(text)
    if smuggled.strip():
        findings.append({'kind': 'invisible', 'label': 'Message written in invisible characters', 'text': cut(smuggled)})
    elif dangerous or longest >= 2 or count >= 5:
        findings.append({'kind': 'invisible', 'label': 'Invisible characters', 'text': f'{count} invisible character{"" if count == 1 else "s"} removed'})
    kept = []
    for part in SENTENCE.findall(text):
        if is_instruction(part):
            findings.append({'kind': 'instruction', 'label': 'Reads like an instruction to an AI', 'text': cut(part)})
            if keep_wording:
                kept.append(part)
        else:
            kept.append(part)
    text = re.sub(r'\n{3,}', '\n\n', re.sub(r'[ \t]+\n', '\n', ''.join(kept)))
    return {'text': text, 'findings': findings}


CHECK = {'html': 'html', 'comment': 'html', 'invisible': 'invisible', 'instruction': 'instruction'}


def inspect(text, hidden=None, keep_wording=False):
    """Scan plus pieces a formatting-aware reader already separated (hidden: [{'reason', 'text'}] or None).

    Returns {'text', 'removed': [{'check', 'reason', 'text'}], 'kept': [...]}; check is styling, invisible, html or instruction.
    With keep_wording, flagged wording stays in the text and is listed under 'kept' instead of 'removed'.
    """
    result = scan_text(text, keep_wording)
    removed = [{'check': 'styling', 'reason': item['reason'], 'text': cut(item['text'], 500)} for item in (hidden or [])]
    kept = []
    for f in result['findings']:
        entry = {'check': CHECK[f['kind']], 'reason': f['label'], 'text': f['text']}
        (kept if keep_wording and f['kind'] == 'instruction' else removed).append(entry)
    return {'text': result['text'], 'removed': removed, 'kept': kept}
