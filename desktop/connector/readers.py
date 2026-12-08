"""Readers that separate what a person sees from what is hidden by formatting.

HTML (inline styles, simple <style> rules, the hidden attribute, comments) and Word .docx
(white text, hidden formatting, fonts under 3pt), plus a careful fetch for web pages.
Everything returned in `hidden` is untrusted text and must never be passed on as content.
"""
from html.parser import HTMLParser
import io
import ipaddress
import re
import socket
import http.client
import ssl
import urllib.parse
import xml.etree.ElementTree as ElementTree
import zipfile

MAX_FETCH = 2_000_000
MAX_DOCX_XML = 20_000_000
TEXT_TYPES = ('text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown')


class ReadError(Exception):
    pass


def tidy(text):
    text = re.sub(r'[ \t\r\f\v ]+', ' ', text)
    text = re.sub(r' ?\n ?', '\n', text)
    return re.sub(r'\n{3,}', '\n\n', text).strip()


# -- HTML ---------------------------------------------------------------
HIDING = [
    (re.compile(r'display\s*:\s*none', re.I), 'display: none'),
    (re.compile(r'visibility\s*:\s*(hidden|collapse)', re.I), 'visibility: hidden'),
    (re.compile(r'(?<![-\w])opacity\s*:\s*0(\.0+)?\s*(;|!|$)', re.I), 'opacity 0'),
    (re.compile(r'font-size\s*:\s*[0-4](\.\d+)?\s*(px|pt)?\s*(;|!|$)', re.I), 'tiny font'),
    (re.compile(r'(?<![-\w])(left|top|text-indent|margin-left|margin-top)\s*:\s*-\d{3,}', re.I), 'pushed off-screen'),
    (re.compile(r'clip\s*:\s*rect\(\s*0|clip-path\s*:\s*inset\(\s*(50|100)%', re.I), 'clipped to nothing'),
    (re.compile(r'(?<![-\w])(width|height)\s*:\s*[01](px)?\s*(;|!|$)', re.I), 'clipped to nothing'),
]
WHITE = re.compile(r'(?<![-\w])color\s*:\s*(#fff(fff)?\b|#f[a-f][f][a-f][f][a-f]\b|white\b|rgba?\(\s*25[0-5]\s*,\s*25[0-5]\s*,\s*25[0-5]\s*[,)]|transparent\b|rgba\([^)]*,\s*0(\.0+)?\s*\))', re.I)
BACKGROUND = re.compile(r'background(-color|-image)?\s*:', re.I)
SKIP = {'script', 'style', 'noscript', 'template', 'head', 'title', 'svg', 'textarea'}
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
BLOCK = {'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'br', 'table', 'ul', 'ol',
         'blockquote', 'pre', 'header', 'footer', 'main', 'nav', 'aside', 'dd', 'dt', 'figcaption', 'td', 'th'}
RULE = re.compile(r'([^{}]+)\{([^{}]*)\}')
SIMPLE = re.compile(r'^([a-z][a-z0-9]*)?((?:[.#][\w-]+)*)$', re.I)


def hiding(declarations):
    """Why a style declaration block hides text, or ''."""
    for rule, reason in HIDING:
        if rule.search(declarations):
            if reason == 'clipped to nothing' and 'width' in rule.pattern and not re.search(r'overflow\s*:\s*hidden', declarations, re.I):
                continue
            return reason
    if WHITE.search(declarations) and not BACKGROUND.search(declarations):
        return 'white or transparent text'
    return ''


class _Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []        # (tag, reason or '' or 'skip')
        self.visible = []
        self.hidden = []
        self.rules = []        # (tag or None, {classes}, id or None, reason)
        self.style = None

    def _reason(self):
        for _, reason in reversed(self.stack):
            if reason:
                return reason
        return ''

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        reason = ''
        if tag in SKIP:
            reason = 'skip'
        elif 'hidden' in attrs:
            reason = 'hidden attribute'
        elif attrs.get('aria-hidden') == 'true' and hiding(attrs.get('style') or ''):
            reason = hiding(attrs.get('style') or '')
        else:
            reason = hiding(attrs.get('style') or '')
            if not reason:
                classes = set((attrs.get('class') or '').split())
                for want_tag, want_classes, want_id, why in self.rules:
                    if (not want_tag or want_tag == tag) and want_classes <= classes and (not want_id or want_id == attrs.get('id')):
                        reason = why
                        break
        if tag == 'style':
            self.style = []
        if tag in BLOCK and not self._reason() and not reason:
            self.visible.append('\n')
        if tag not in VOID:
            self.stack.append((tag, reason))

    def handle_startendtag(self, tag, attributes):
        if tag in BLOCK and not self._reason():
            self.visible.append('\n')

    def handle_endtag(self, tag):
        if tag == 'style' and self.style is not None:
            self._learn(''.join(self.style))
            self.style = None
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break
        if tag in BLOCK and not self._reason():
            self.visible.append('\n')

    def _learn(self, css):
        css = re.sub(r'/\*[\s\S]*?\*/', '', css)
        for selectors, declarations in RULE.findall(css):
            reason = hiding(declarations)
            if not reason:
                continue
            for selector in selectors.split(','):
                match = SIMPLE.match(selector.strip())
                if not match or not (match.group(1) or match.group(2)):
                    continue
                parts = re.findall(r'[.#][\w-]+', match.group(2) or '')
                classes = {p[1:] for p in parts if p[0] == '.'}
                ids = [p[1:] for p in parts if p[0] == '#']
                if match.group(1) in ('body', 'html') and not classes and not ids:
                    continue
                self.rules.append(((match.group(1) or '').lower() or None, classes, ids[0] if ids else None, reason))

    def handle_data(self, data):
        if self.style is not None:
            self.style.append(data)
            return
        reason = self._reason()
        if reason == 'skip':
            return
        if reason:
            if data.strip() and len(self.hidden) < 40:
                last = self.hidden[-1] if self.hidden else None
                if last and last['reason'] == reason and last['depth'] == len(self.stack):
                    last['text'] += data
                else:
                    self.hidden.append({'reason': reason, 'text': data, 'depth': len(self.stack)})
            return
        self.visible.append(data)

    def handle_comment(self, data):
        if data.strip() and len(self.hidden) < 40 and not re.fullmatch(r'\s*(StartFragment|EndFragment|\[if [^\]]*\][\s\S]*)\s*', data):
            self.hidden.append({'reason': 'HTML comment', 'text': data, 'depth': -1})


def read_html(source):
    """{'text': visible text, 'hidden': [{'reason', 'text'}]} for an HTML document. Nothing is executed or loaded.

    Style rules are read in document order: a rule only applies to elements that come after its <style> block,
    and only simple selectors (tag, .class, #id) are understood. External stylesheets are not fetched.
    """
    page = _Page()
    # Read <style> blocks first so rules defined after the content still apply.
    for block in re.findall(r'<style\b[^>]*>([\s\S]*?)</style\s*>', source, re.I):
        page._learn(block)
    page.feed(source)
    page.close()
    hidden = [{'reason': h['reason'], 'text': tidy(h['text'])[:500]} for h in page.hidden if tidy(h['text'])]
    return {'text': tidy(''.join(page.visible)), 'hidden': hidden}


# -- Word ---------------------------------------------------------------
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def _on(element):
    return element is not None and (element.get(W + 'val') or '').lower() not in ('0', 'false', 'off', 'none')


def read_docx(data):
    """{'text', 'hidden'} for a .docx given as bytes: white or near-white text, hidden formatting, fonts under 3pt."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            info = archive.getinfo('word/document.xml')
            if info.file_size > MAX_DOCX_XML:
                raise ReadError('file_too_large')
            xml = archive.read(info)
        root = ElementTree.fromstring(xml)
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError) as error:
        raise ReadError('not_a_docx') from error
    lines, hidden = [], []
    for paragraph in root.iter(W + 'p'):
        line = []
        for run in paragraph.iter(W + 'r'):
            text = ''
            for child in run:
                if child.tag == W + 't':
                    text += child.text or ''
                elif child.tag == W + 'tab':
                    text += ' '
                elif child.tag in (W + 'br', W + 'cr'):
                    text += '\n'
            if not text:
                continue
            properties, reason = run.find(W + 'rPr'), ''
            if properties is not None:
                colour = (getattr(properties.find(W + 'color'), 'attrib', {}).get(W + 'val') or '').lower()
                size = properties.find(W + 'sz')
                size = float(size.get(W + 'val') or 0) if size is not None else 0  # half-points
                shaded = properties.find(W + 'shd') is not None or properties.find(W + 'highlight') is not None
                if _on(properties.find(W + 'vanish')) or _on(properties.find(W + 'webHidden')):
                    reason = 'hidden text formatting'
                elif re.fullmatch(r'[0-9a-f]{6}', colour) and not shaded and all(int(colour[i:i + 2], 16) >= 0xF5 for i in (0, 2, 4)):
                    reason = 'white text'
                elif 0 < size < 6:
                    reason = f'font size {size / 2:g}pt'
            if reason:
                if hidden and hidden[-1]['reason'] == reason and hidden[-1]['p'] is paragraph:
                    hidden[-1]['text'] += text
                elif len(hidden) < 40:
                    hidden.append({'reason': reason, 'text': text, 'p': paragraph})
            else:
                line.append(text)
        lines.append(''.join(line))
    return {'text': tidy('\n'.join(lines)), 'hidden': [{'reason': h['reason'], 'text': tidy(h['text'])[:500]} for h in hidden if tidy(h['text'])]}


# -- web ----------------------------------------------------------------
def _connection(parts, allow_private, timeout):
    host = parts.hostname
    port = parts.port or (443 if parts.scheme == 'https' else 80)
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not addresses:
        raise ReadError('host_not_found')
    if not allow_private and any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ReadError('private_address_refused')

    # Connect to the checked addresses; retain the hostname for TLS and Host.
    last_error = None
    for family, kind, protocol, _, address in addresses:
        sock = socket.socket(family, kind, protocol)
        try:
            sock.settimeout(timeout)
            sock.connect(address)
            if parts.scheme == 'https':
                sock = ssl.create_default_context().wrap_socket(sock, server_hostname=host)
            cls = http.client.HTTPSConnection if parts.scheme == 'https' else http.client.HTTPConnection
            connection = cls(host, port, timeout=timeout)
            connection.sock = sock
            return connection
        except OSError as error:
            sock.close()
            last_error = error
    raise ReadError('fetch_failed') from last_error


def fetch(url, *, allow_private=False, timeout=12):
    """Read up to 2 MB of text, checking each redirect's destination."""
    for _ in range(4):
        connection = None
        try:
            parts = urllib.parse.urlsplit(url)
            if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username is not None:
                raise ReadError('unsupported_url')
            connection = _connection(parts, allow_private, timeout)
            target = urllib.parse.urlunsplit(('', '', parts.path or '/', parts.query, ''))
            connection.request('GET', target, headers={'User-Agent': 'KOBO-Connector/0.3', 'Accept': 'text/html,text/plain'})
            with connection.getresponse() as response:
                if response.status in (301, 302, 303, 307, 308) and response.getheader('Location'):
                    url = urllib.parse.urljoin(url, response.getheader('Location'))
                    continue
                if not 200 <= response.status < 300:
                    raise ReadError(f'http_{response.status}')
                kind = response.headers.get_content_type().lower()
                if kind not in TEXT_TYPES:
                    raise ReadError('unsupported_content_type')
                body = response.read(MAX_FETCH + 1)
                if len(body) > MAX_FETCH:
                    raise ReadError('page_too_large')
                try:
                    return url, kind, body.decode(response.headers.get_content_charset() or 'utf-8', errors='replace')
                except LookupError:
                    return url, kind, body.decode('utf-8', errors='replace')
        except (ValueError, http.client.HTTPException, OSError) as error:
            raise ReadError('fetch_failed') from error
        finally:
            if connection:
                connection.close()
    raise ReadError('too_many_redirects')
