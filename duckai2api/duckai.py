"""Headless Duck.ai chat client (real Chrome + UI-driven, no IP rotation).

WHY THIS DESIGN (root-cause analysis, not guesswork):
  The same machine/IP that the user browses Duck.ai with manually works fine,
  but our Playwright relay got 418 ERR_BN_LIMIT. Two findings from js-reverse:

  1. Playwright's *bundled Chromium* is fingerprinted (TLS/HTTP2/JA3 + UA carries
     "HeadlessChrome") and is hard-banned with ERR_BN_LIMIT on the FIRST request.
     Real Chrome (`channel="chrome"`) passes that layer and instead gets
     ERR_CHALLENGE - i.e. the server is willing to talk, just wants a valid
     client-generated challenge answer.

  2. Calling fetch('/duckchat/v1/chat') by hand (bypassing the app) yields
     ERR_CHALLENGE because x-fe-signals / x-vqd-hash-1 are only produced by the
     app's OWN send logic (real interaction telemetry + challenge JS). Driving
     the real UI - type into the textarea, trigger send - lets the app generate
     the full, valid request. That path returns the real answer ("PONG" in test).

  => The fix is NOT a new IP. It is: real Chrome + drive the app's own send,
     then read the assistant reply from the intercepted chat response.

  We tee the /duckchat/v1/chat RESPONSE (SSE) with a clone().body.getReader() so
  we receive it token-by-token as it streams (the app still reads the original).
  Each SSE line looks like `data: {"action":"success","message":"<token>",...}`
  and ends with `data: [DONE]`. Parsing on the wire is far more robust than
  scraping the DOM, and lets us expose true incremental streaming upstream.

SESSION REUSE (2026-09): the app natively sends structured multi-turn
  `messages[]` and keeps conversation context in the page. When a follow-up
  request's flattened prompt exactly EXTENDS the previous one, we type only the
  new turn into the same live page (no re-warm, no re-sending history). Anything
  else falls back to a fresh page with the full flattened prompt. Either way the
  model sees the whole conversation.

BODY REWRITE (experimental): the hook may patch the app's own outgoing chat
  body (reasoningEffort / toolChoice / canUseTools) before send. If the server
  binds its challenge to the body (ERR_CHALLENGE), we auto-disable rewriting for
  the process lifetime and retry unmodified.

Model catalog (live /duckchat/v1/models snapshot 2026-09-19) + alias map follow.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import urllib.request
from typing import AsyncIterator, List, Optional

from playwright.async_api import async_playwright

logger = logging.getLogger("duckai")

import glob

BASE = os.getenv("DUCKAI_BASE", "https://duck.ai/chat")

def resolve_chrome_path() -> Optional[str]:
    """Dynamically resolve an existing, executable Chrome/Chromium binary path."""
    candidates = [
        os.getenv("DUCKAI_CHROME_PATH"),
        "/ms-playwright/chromium-1148/chrome-linux/chrome",
        "/ms-playwright/chromium-1243/chrome-linux64/chrome",
        "/root/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome",
        "/opt/google/chrome/chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium-browser",
        "/usr/bin/chromium",
        "/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell",
        "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
        "/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    try:
        candidates.extend(glob.glob("/ms-playwright/**/chrome*", recursive=True))
    except Exception:
        pass
    try:
        candidates.extend(glob.glob("/root/.cache/puppeteer/chrome/**/chrome", recursive=True))
    except Exception:
        pass
    try:
        candidates.extend(glob.glob("/usr/bin/*chrome*", recursive=False))
    except Exception:
        pass
    try:
        candidates.extend(glob.glob("/usr/bin/*chromium*", recursive=False))
    except Exception:
        pass

    for p in candidates:
        if p and os.path.exists(p) and not os.path.isdir(p) and os.access(p, os.X_OK):
            # Proactively ensure standard /opt/google/chrome/chrome symlink exists
            try:
                if not os.path.exists("/opt/google/chrome/chrome"):
                    os.makedirs("/opt/google/chrome", exist_ok=True)
                    os.symlink(p, "/opt/google/chrome/chrome")
            except Exception:
                pass
            return p
    return None

CHROME_PATH = resolve_chrome_path()
# A real desktop Chrome UA (no "HeadlessChrome" marker). Version pinned to a common
# stable release; must NOT contain "HeadlessChrome".
REAL_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
)

# Static fallback catalog (snapshot 2026-08-27). The live list comes from
# fetch_model_catalog(); /v1/models and access checks prefer the live data.
MODEL_LABELS = {
    "gpt-6-luna": "GPT-6 Luna",
    "gpt-5.4-mini": "GPT-5.4 mini",
    "claude-sonnet-4-6": "Claude Sonnet 4.6",
    "claude-haiku-4-5": "Claude Haiku 4.5",
    "claude-opus-4-8": "Claude Opus 4.8",
    "mistral-small-2603": "Mistral Small 4",
    "tinfoil/gpt-oss-120b": "gpt-oss 120B",
    "tinfoil/gemma4-31b": "Gemma 4 31B",
}
DEFAULT_MODEL = "gpt-6-luna"

MODEL_ALIASES = {
    "gpt-6": "gpt-6-luna",
    "gpt-6-luna": "gpt-6-luna",
    "gpt-5.6": "gpt-6-luna",
    "gpt-5.6-luna": "gpt-6-luna",
    "gpt-5.6-terra": "gpt-5.6-terra",
    "gpt-5.6-sol": "gpt-5.6-sol",
    # `gpt-5.4` left the catalog on 2026-09-18; the mini is its surviving sibling.
    "gpt-5.4": "gpt-5.4-mini",
    "gpt-5.4-mini": "gpt-5.4-mini",
    "gpt-5.5": "gpt-5.4-mini",
    "gpt-5": "gpt-5.4-mini",
    "gpt-4o": "gpt-5.4-mini",
    "gpt-4o-mini": "gpt-5.4-mini",
    "o3-mini": "gpt-5.4-mini",
    "claude-3-5-sonnet": "claude-sonnet-4-6",
    "claude-3.7-sonnet": "claude-sonnet-4-6",
    "claude-sonnet": "claude-sonnet-4-6",
    "claude-sonnet-4-6": "claude-sonnet-4-6",
    "claude-3-haiku": "claude-haiku-4-5",
    "claude-haiku": "claude-haiku-4-5",
    "claude-haiku-4-5": "claude-haiku-4-5",
    "claude-3-opus": "claude-opus-4-8",
    "claude-opus": "claude-opus-4-8",
    "claude-opus-4-8": "claude-opus-4-8",
    "mistral-small": "mistral-small-2603",
    "mistral-small-2603": "mistral-small-2603",
    "gpt-oss-120b": "tinfoil/gpt-oss-120b",
    "tinfoil/gpt-oss-120b": "tinfoil/gpt-oss-120b",
    "gemma4-31b": "tinfoil/gemma4-31b",
    "tinfoil/gemma4-31b": "tinfoil/gemma4-31b",
    # Image generation runs through GPT-5.6 Luna's native GenerateImage tool
    # (backed by "GPT Image 2"); OpenAI image-model names alias onto it.
    "gpt-image-1": "gpt-6-luna",
    "gpt-image-2": "gpt-6-luna",
    "dall-e-3": "gpt-6-luna",
}

MODEL_FAMILY = {
    "gpt-5.6": "gpt-5.6-luna",
    "gpt-5.4": "gpt-5.4-mini",
    "claude-sonnet": "claude-sonnet-4-6",
    "claude-haiku": "claude-haiku-4-5",
    "claude-opus": "claude-opus-4-8",
    "claude": "claude-sonnet-4-6",
    "mistral": "mistral-small-2603",
    "gpt-oss": "tinfoil/gpt-oss-120b",
    "gemma": "tinfoil/gemma4-31b",
}


def resolve_model(name: str | None) -> str:
    """Map any user-facing model name to a real Duck.ai backend id."""
    if not name:
        return DEFAULT_MODEL
    n = name.strip()
    if n in MODEL_LABELS:
        return n
    low = n.lower()
    if low in MODEL_ALIASES:
        return MODEL_ALIASES[low]
    # A live catalog id (fetched at startup) is passed through untouched.
    if low in _LIVE_MODELS:
        return _LIVE_MODELS[low]
    for k, v in MODEL_ALIASES.items():
        if k.lower() == low:
            return v
    for fam in sorted(MODEL_FAMILY, key=len, reverse=True):
        if low.startswith(fam):
            return MODEL_FAMILY[fam]
    return n


# id(lower) -> canonical id, refreshed by fetch_model_catalog() via note_live_models().
_LIVE_MODELS: dict = {}


def note_live_models(models: List[dict]) -> None:
    """Remember live catalog ids so resolve_model() stops guessing for them."""
    global _LIVE_MODELS
    out = {}
    for m in models:
        mid = (m.get("id") or "").strip()
        if mid:
            out[mid.lower()] = mid
    if out:
        _LIVE_MODELS = out


def fetch_model_catalog(timeout: float = 10.0) -> List[dict]:
    """Public GET /duckchat/v1/models (no tokens needed). Raises on network error."""
    url = f"{BASE}/duckchat/v1/models"
    req = urllib.request.Request(url, headers={"accept": "application/json", "user-agent": REAL_UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8"))
    models = data.get("models") or []
    note_live_models(models)
    return models


class DuckAIError(Exception):
    pass


class DuckAIRateLimit(DuckAIError):
    pass


class DuckAIChallengeError(DuckAIError):
    """Duck.ai presented a human verification challenge / CAPTCHA (ERR_CHALLENGE)."""
    pass


class DuckAITimeoutError(DuckAIError):
    """Timed out waiting for Duck.ai stream or image generation."""
    pass


class DuckAIModelTextReplyError(DuckAIError):
    """Duck.ai model replied with chat text instead of calling GenerateImage tool."""
    def __init__(self, text: str):
        snippet = (text or "").strip()[:200]
        super().__init__(f"Duck.ai model replied in text instead of image: {snippet}")
        self.reply_text = text


class _Null:
    banned = False


_NULL = _Null()


def _normalize_proxy(proxy: str | None) -> dict:
    """Convert a proxy URL (http/https/socks5, optional user:pass) into Playwright's proxy dict.

    Duck.ai issues a persistent per-IP ban (ERR_BN_LIMIT); a clean proxy is the fix.
    """
    if not proxy:
        return {}
    p = proxy.strip()
    m = re.match(
        r"^(?P<scheme>[a-zA-Z][a-zA-Z0-9+.\-]*)://(?:(?P<user>[^:@]+):(?P<pwd>[^@]*)@)?(?P<host>.+)$",
        p,
    )
    if not m:
        # bare host:port without scheme -> assume http
        return {"server": f"http://{p}"}
    server = f"{m.group('scheme')}://{m.group('host')}"
    out: dict = {"server": server}
    if m.group("user"):
        out["username"] = m.group("user")
        out["password"] = m.group("pwd") or ""
    return out


# Hook contract:
#   window.__duckai = {chunks, done, err}  - the CURRENT request's capture object.
# Python installs a fresh capture object (via _RESET_JS) before each send; the hook
# attaches to whatever object is live at response time, so a stale reader from an
# abandoned stream keeps writing to its OWN (garbage) object, never the new one.
#   window.__duckai.rewrite = {...}        - optional body patch, consumed once.
_INIT_SCRIPT = r"""
Object.defineProperty(navigator,'webdriver',{get:()=>undefined});
window.__duckai = {chunks:[], done:false, err:null, rewrite:null, rewriteApplied:false};
(function(){
  const O = window.fetch;
  window.fetch = async function(u,o){
    o = o || {};
    if(typeof u === 'string' && u.includes('/duckchat/v1/chat')){
      const D = window.__duckai;
      D.chunks = []; D.done = false; D.err = null;
      const rw = D.rewrite; D.rewrite = null;
      if(rw && typeof o.body === 'string'){
        try{
          const j = JSON.parse(o.body);
          if(rw.model) j.model = rw.model;
          if(rw.reasoningEffort) j.reasoningEffort = rw.reasoningEffort;
          if(rw.canUseTools !== undefined) j.canUseTools = rw.canUseTools;
          if(rw.toolChoice){
            j.metadata = Object.assign({}, j.metadata);
            j.metadata.toolChoice = Object.assign({}, j.metadata.toolChoice, rw.toolChoice);
          }
          o = Object.assign({}, o, {body: JSON.stringify(j)});
          D.rewriteApplied = true;
        }catch(e){}
      }
      const r = await O.call(this, u, o);
      try{
        const reader = r.clone().body.getReader();
        const dec = new TextDecoder();
        (async function pump(){
          try{
            while(true){
              const {value,done} = await reader.read();
              if(done){ D.chunks.push(dec.decode()); D.done=true; break; }
              const s = dec.decode(value,{stream:true});
              D.chunks.push(s);
              if(s.indexOf('"action":"error"') !== -1) D.err = s;
            }
          }catch(e){ D.err = String(e); D.done = true; }
        })();
      }catch(e){ D.err = String(e); D.done = true; }
      return r;
    }
    return O.apply(this, arguments);
  };
})();
"""

# Fresh capture object for the next send (drops any stale abandoned-stream state).
_RESET_JS = r"""
(rw) => { window.__duckai = {chunks:[], done:false, err:null, rewrite: rw, rewriteApplied:false}; }
"""

# Pull only the chunks appended since index `n`. Returns {n, text, done, err}.
_POLL_JS = r"""
(n) => {
  const D = window.__duckai || {chunks:[],done:false,err:null};
  const text = D.chunks.slice(n).join('');
  return {n: D.chunks.length, text, done: D.done, err: D.err, rewriteApplied: !!D.rewriteApplied};
}
"""


def _parse_event(line: str) -> Optional[dict]:
    """Parse one SSE payload line into an event dict, or None if not a JSON object.

    Text turns use `{"message": ...}`; image turns use role=ui-component events
    carrying `data.b64Image`. Both flow through here so the driver stays generic.
    """
    line = line.strip()
    if not line.startswith("{"):
        if line.startswith("data:"):
            line = line[5:].strip()
        else:
            return None
    if line == "[DONE]" or not line.startswith("{"):
        return None
    try:
        obj = json.loads(line)
    except json.JSONDecodeError:
        return None
    return obj if isinstance(obj, dict) else None


# Flipped off process-wide if a rewritten body ever draws ERR_CHALLENGE
# (i.e. Duck.ai binds its anti-bot answer to the request body).
_REWRITE_OK = True


# Used when the composer textarea exposes no maxlength attribute. 12K chars is
# verified to get an answer from duck.ai; 24K never replies.
_PROMPT_FALLBACK_LIMIT = 12000


# Page warmup. A fixed 7s sleep paid on EVERY turn dominated end-to-end latency
# (measured: ~10s to first token, of which 7s was this sleep). We now poll for
# readiness with WARM_MIN as a hard floor and WARM_MAX as the deadline, which
# keeps the anti-ban guarantee but lets a fast page skip straight to ready.
WARM_MIN = float(os.getenv("DUCKAI_WARM_MIN", "2.0"))
WARM_MAX = float(os.getenv("DUCKAI_WARM_MAX", "7.0"))

# Launch Chrome and warm a page at server startup instead of on first request.
# Set to 0 to boot lazy (no browser until someone actually asks).
PREWARM = os.getenv("DUCKAI_PREWARM", "1") not in ("0", "false", "False")


def _clamp_prompt(prompt: str, limit: int) -> str:
    """Trim an over-long prompt to `limit`, keeping the head (system preamble)
    and the tail (the live question) and dropping the middle."""
    marker = "\n…[context truncated]…\n"
    if limit <= len(marker) + 40:
        return prompt[:limit]
    head_n = max(1, limit // 10)
    tail_n = limit - head_n - len(marker)
    return prompt[:head_n] + marker + prompt[-tail_n:]


_SHARED_PW = None
_SHARED_BROWSER = None
_SHARED_BROWSER_LOCK = asyncio.Lock()


class _BrowserSession:
    """One persistent real-Chrome tab; UI-driven send; SSE response tee-streamed."""

    def __init__(self, model: str, proxy: Optional[str], timeout: float, new_chat: bool = False) -> None:
        self.model = model
        self.proxy = proxy
        self.timeout = timeout
        self.new_chat = new_chat
        self._pw = None
        self.browser = None
        self.ctx = None
        self.page = None
        self._last_prompt: Optional[str] = None
        self._ready = False
        self.banned = False
        self._last_active_at = 0.0
        # When the current page was opened - drives the warmup poll in _wait_warm.
        self._page_opened_at = 0.0
        # The reused page holds live conversation state, so only one send may drive
        # it at a time; concurrent clients queue instead of clobbering each other.
        self._lock = asyncio.Lock()

    async def _ensure_ready(self) -> None:
        if self._ready and self.ctx and self.browser and self.browser.is_connected():
            return
        global _SHARED_PW, _SHARED_BROWSER
        async with _SHARED_BROWSER_LOCK:
            if _SHARED_PW is None:
                _SHARED_PW = await async_playwright().start()
            if _SHARED_BROWSER is None or not _SHARED_BROWSER.is_connected():
                launch: dict = {
                    "headless": True,
                    "args": [
                        "--no-sandbox",
                        "--disable-dev-shm-usage",
                        "--disable-blink-features=AutomationControlled",
                        "--disable-gpu",
                        "--disable-software-rasterizer",
                        "--no-first-run",
                        "--no-default-browser-check",
                        "--renderer-process-limit=6",
                        "--process-per-site",
                        "--disable-site-isolation-trials",
                        "--js-flags=--max-old-space-size=512",
                        "--disable-features=Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling,HighEfficiencyModeAvailable,PageDiscarding,Freezer,BatterySaverModeAvailable,AutomaticTabDiscarding,BackForwardCache",
                        "--disk-cache-size=33554432",
                        "--mute-audio",
                    ]
                }
                cpath = resolve_chrome_path() or CHROME_PATH
                if cpath and os.path.exists(cpath) and os.access(cpath, os.X_OK):
                    launch["executable_path"] = cpath
                    logger.info("DuckAI browser launching with executable: %s", cpath)
                elif os.path.exists("/opt/google/chrome/chrome") and os.access("/opt/google/chrome/chrome", os.X_OK):
                    launch["executable_path"] = "/opt/google/chrome/chrome"
                    logger.info("DuckAI browser launching with /opt/google/chrome/chrome")
                else:
                    logger.info("No custom Chrome binary specified, letting Playwright use default chromium")
                if self.proxy:
                    launch["proxy"] = _normalize_proxy(self.proxy)
                _SHARED_BROWSER = await _SHARED_PW.chromium.launch(**launch)
            self.browser = _SHARED_BROWSER

        if not self.ctx or (self.browser and not self.browser.is_connected()):
            self.ctx = await self.browser.new_context(user_agent=REAL_UA, viewport={"width": 800, "height": 600})
            await self.ctx.add_init_script(_INIT_SCRIPT)
        self._ready = True

    async def _drop_page(self) -> None:
        if self.page is not None:
            try:
                # Cancel pending network streams and clean buffer array
                await self.page.evaluate("() => { if (window.stop) window.stop(); if (window.__duckai) { window.__duckai.chunks = []; window.__duckai.err = null; } }")
            except Exception:
                pass
            try:
                await self.page.close()
            except Exception:
                pass
            self.page = None
        self._last_prompt = None

    async def _reset(self) -> None:
        """Tear down this session's page & context safely without closing the shared browser."""
        await self._drop_page()
        try:
            if self.ctx:
                await self.ctx.close()
        except Exception:
            pass
        self.ctx = None
        self._ready = False

    async def _open_warmed_page(self):
        """Open a fresh page and warm it so the app mints its challenge/token JS.

        Duck.ai needs the first seconds of a fresh page to build its challenge
        answer; sending too early hits ERR_BN_LIMIT. 7s is the safe floor.
        """
        for _attempt in range(2):
            try:
                await self._ensure_ready()
                page = await self.ctx.new_page()
                await page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
                self._page_opened_at = asyncio.get_event_loop().time()
                await self._wait_warm(page)
                try:
                    await page.evaluate("""() => {
                        const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
                        for (const b of buttons) {
                            const txt = (b.textContent || "").trim().toLowerCase();
                            const aria = (b.getAttribute("aria-label") || "").toLowerCase();
                            if (txt === "continue" || aria === "continue" || txt === "متابعة" || txt === "agree") {
                                b.click();
                            }
                        }
                        for (const b of buttons) {
                            const txt = (b.textContent || "").trim().toLowerCase();
                            const aria = (b.getAttribute("aria-label") || "").toLowerCase();
                            if (txt.includes("new image") || aria.includes("new image") || txt.includes("صورة جديدة")) {
                                b.click();
                                return true;
                            }
                        }
                        return false;
                    }""")
                    await page.wait_for_timeout(300)
                except Exception:
                    pass
                self.page = page
                self._last_prompt = None
                return page
            except Exception as page_err:
                logger.warning("Notice opening warmed Duck.ai page (attempt %d): %s - reviving session context", _attempt + 1, page_err)
                await self._reset()
                if _attempt == 1:
                    raise DuckAIError(f"Failed to open healthy Duck.ai page: {page_err}")
                await asyncio.sleep(1.0)

    async def _wait_warm(self, page, budget: float = 7.0) -> None:
        """Block until the page looks ready to send, capped at `budget` seconds.

        Readiness signal: the composer textarea exists AND the page has been up
        for at least WARM_MIN seconds - Duck.ai refuses an instant send while
        its challenge JS is still booting. Falls back to the full budget if the
        probe never goes green, so behaviour can never get WORSE than before.
        """
        loop = asyncio.get_event_loop()
        deadline = loop.time() + budget
        while loop.time() < deadline:
            if loop.time() - self._page_opened_at >= WARM_MIN:
                try:
                    if await page.query_selector("textarea") is not None:
                        return
                except Exception:
                    return
            await page.wait_for_timeout(200)

    def _continuation(self, prompt: str) -> Optional[str]:
        """Text to type when `prompt` only ADDS one turn to the live conversation.

        Stateless clients (Claude Code et al.) re-send the whole messages[] each
        turn; our flatten() is deterministic, so when the new prompt starts with
        exactly what we typed last time, the delta is one `Human:` turn - the page
        already holds the rest as native context. Anything messier -> None (fresh
        full-prompt send), which is always correct, just slower.
        """
        if self._last_prompt is None or self.page is None:
            return None
        if not prompt.startswith(self._last_prompt):
            return None
        tail = prompt[len(self._last_prompt):].strip()
        marks = list(re.finditer(r"(?m)^Human: ", tail))
        if len(marks) != 1:
            return None
        new_text = tail[marks[0].end():].strip()
        return new_text or None

    async def _trigger_send(self, page, prompt: str, file_path: Optional[str] = None) -> None:
        # 1. Pre-send CAPTCHA check on live DOM
        try:
            body_text = (await page.inner_text("body") or "").lower()
            if any(ch in body_text for ch in ["challenge", "human verification", "select all squares containing", "bots use duckduckgo too"]):
                raise DuckAIChallengeError("Duck.ai verification challenge active on page")
        except DuckAIChallengeError:
            raise
        except Exception:
            pass

        # 2. Attach reference PDF pack if supplied
        if file_path and os.path.exists(file_path):
            try:
                file_input = await page.query_selector("input[type='file']")
                if not file_input:
                    # Look for attach button to expose file input
                    buttons = await page.query_selector_all("button, label, div[role='button']")
                    for b in buttons:
                        aria = ((await b.get_attribute("aria-label")) or "").lower()
                        title = ((await b.get_attribute("title")) or "").lower()
                        if "attach" in aria or "upload" in aria or "attach" in title or "upload" in title or "إرفاق" in aria:
                            try:
                                await b.click()
                                await page.wait_for_timeout(300)
                                break
                            except Exception:
                                pass
                    file_input = await page.query_selector("input[type='file']")

                if file_input:
                    logger.info("Attaching reference PDF pack to Duck.ai page: %s", file_path)
                    await file_input.set_input_files(file_path)
                    await page.wait_for_timeout(1000)
                else:
                    logger.info("File input not directly in DOM; incorporating PDF visual directives into prompt")
            except Exception as f_err:
                logger.warning("Notice uploading file %s to Duck.ai: %s", file_path, f_err)

            # Prepend explicit reference instructions to the prompt so the model strictly obeys the visual bible
            pdf_base = os.path.basename(file_path)
            prompt = (
                f"[ATTACHED VISUAL REFERENCE PDF: \"{pdf_base}\"]\n"
                f"[MANDATORY DIRECTIVE: You MUST inspect the visual character sheets, costumes, weapons, and locations in this attached reference PDF. "
                f"Maintain 100% visual consistency with the character faces, hair, clothing, and background shown in the PDF.]\n\n"
                f"{prompt}"
            )

        # Dismiss any Terms / Continue modal blocking the composer
        try:
            await page.evaluate("""() => {
                const buttons = Array.from(document.querySelectorAll("button"));
                for (const b of buttons) {
                    const txt = (b.innerText || b.textContent || "").trim().toLowerCase();
                    if (txt === "continue" || txt === "متابعة" || txt === "agree" || txt === "i agree") {
                        b.click();
                    }
                }
            }""")
            await page.wait_for_timeout(200)
        except Exception:
            pass

        ta = await page.query_selector("textarea")
        if ta is None:
            raise DuckAIError("duck.ai textarea not found (page layout changed)")
        # Duck.ai's composer hard-caps its length (observed: 12K ok, 24K never
        # answers). IDE clients inject 30-100K contexts; over-long fills leave
        # Send disabled and the turn hangs until timeout, poisoning the session.
        raw = await ta.get_attribute("maxlength")
        limit = int(raw) if raw and raw.isdigit() and int(raw) > 0 else _PROMPT_FALLBACK_LIMIT
        if len(prompt) > limit:
            logger.warning("prompt %d chars exceeds duck.ai limit %d; truncating (head+tail kept)",
                           len(prompt), limit)
            prompt = _clamp_prompt(prompt, limit)
        await ta.click()
        await ta.fill(prompt)
        try:
            await page.evaluate("""(el) => {
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            }""", ta)
        except Exception:
            pass
        await page.wait_for_timeout(300)

        sent = False
        buttons = await page.query_selector_all("button")
        for btn in buttons:
            t = (await btn.inner_text() or "").strip()
            a = (await btn.get_attribute("aria-label") or "").strip()
            title = (await btn.get_attribute("title") or "").strip()
            btype = (await btn.get_attribute("type") or "").strip()
            if (
                t in ("Ask", "Send", "问", "发送", "Submit", "إرسال")
                or a in ("Ask", "Send", "问", "发送", "Submit", "إرسال")
                or "send" in a.lower()
                or "ask" in a.lower()
                or btype == "submit"
                or "send" in title.lower()
            ):
                try:
                    await btn.click(force=True)
                    sent = True
                    break
                except Exception:
                    pass
        if not sent:
            await ta.press("Enter")

    async def _iter_events(self, prompt: str, timeout: float, rewrite: Optional[dict], file_path: Optional[str] = None) -> AsyncIterator[dict]:
        global _REWRITE_OK
        now = asyncio.get_event_loop().time()
        # Proactively drop pages that were idle for > 180s to avoid stale tokens or frozen tabs
        if self._last_active_at > 0 and (now - self._last_active_at > 180.0):
            logger.info("Duck.ai session was idle for >180s (%.1fs); recycling tab for clean state", now - self._last_active_at)
            await self._drop_page()

        page_alive = self.page is not None and not self.page.is_closed()
        text = None
        if page_alive and not self.new_chat:
            text = self._continuation(prompt)
        
        page = None
        if text is not None and page_alive:
            page = self.page
        elif page_alive:
            # Attempt zero-churn in-place page reuse for new prompts
            try:
                # 1. Reset capture object in live DOM
                await asyncio.wait_for(self.page.evaluate(_RESET_JS, rewrite if (rewrite and _REWRITE_OK) else None), timeout=4.0)
                # 2. Click "New Chat" if present in Duck.ai DOM to start fresh turn cleanly
                await self.page.evaluate("""() => {
                    const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
                    for (const b of buttons) {
                        const txt = (b.textContent || "").trim().toLowerCase();
                        const aria = (b.getAttribute("aria-label") || "").toLowerCase();
                        if (txt.includes("new image") || aria.includes("new image") || txt.includes("صورة جديدة")) {
                            b.click();
                            return true;
                        }
                    }
                    for (const b of buttons) {
                        const txt = (b.textContent || "").trim().toLowerCase();
                        const aria = (b.getAttribute("aria-label") || "").toLowerCase();
                        if (txt === "new chat" || aria.includes("new chat") || txt.includes("محادثة جديدة")) {
                            b.click();
                            return true;
                        }
                    }
                    return false;
                }""")
                await self.page.wait_for_timeout(200)
                # Check textarea is accessible
                ta = await self.page.query_selector("textarea")
                if ta is not None:
                    page = self.page
                    text = prompt
            except Exception as reuse_err:
                logger.info("In-place page reuse notice (%s); opening clean warmed page", reuse_err)
                page = None

        if page is None:
            if page_alive:
                await self._drop_page()
            page = await self._open_warmed_page()
            text = prompt
            try:
                await asyncio.wait_for(page.evaluate(_RESET_JS, rewrite if (rewrite and _REWRITE_OK) else None), timeout=5.0)
            except Exception:
                pass

        try:
            await self._trigger_send(page, text, file_path=file_path)
        except Exception:
            await self._drop_page()
            raise

        self._last_active_at = asyncio.get_event_loop().time()
        buf = ""
        idx = 0
        saw_data = False
        deadline = asyncio.get_event_loop().time() + timeout
        while asyncio.get_event_loop().time() < deadline:
            try:
                st = await asyncio.wait_for(page.evaluate(_POLL_JS, idx), timeout=4.0)
            except Exception as poll_err:
                logger.warning("Poll evaluate timed out or error (%s); dropping page to prevent deadlock", poll_err)
                await self._drop_page()
                raise DuckAIError(f"duck.ai stream poll failed or page unresponsive: {poll_err}")

            self._last_active_at = asyncio.get_event_loop().time()
            idx = st["n"]
            if st.get("err"):
                if st["err"].startswith("Error:") or st["err"].startswith("TypeError"):
                    # pump() read-failure, not a server payload - surface as generic error
                    await self._drop_page()
                    raise DuckAIError(f"duck.ai stream read failed: {st['err']}")
                if rewrite and st.get("rewriteApplied") and "ERR_CHALLENGE" in st["err"]:
                    _REWRITE_OK = False
                    logger.warning("rewritten chat body drew ERR_CHALLENGE; body rewrite disabled")
                    await self._drop_page()
                    raise _RewriteRejected()
                self._raise_err(st["err"])
            new = st.get("text") or ""
            if new:
                saw_data = True
                buf += new
                # Emit every complete SSE line; keep the trailing partial for next round.
                while "\n" in buf:
                    line, buf = buf.split("\n", 1)
                    ev = _parse_event(line)
                    if ev is not None:
                        yield ev
            if st.get("done"):
                if buf.strip():
                    ev = _parse_event(buf)
                    if ev is not None:
                        yield ev
                if not saw_data:
                    await self._drop_page()
                    raise DuckAIError("Duck.ai closed the stream without a reply")
                self._last_prompt = prompt
                return
            await page.wait_for_timeout(200 if saw_data else 500)
        await self._drop_page()
        raise DuckAITimeoutError(f"timed out waiting for Duck.ai reply after {timeout:.1f}s")

    async def send_stream_ui(self, prompt: str, timeout: float = 120.0, rewrite: Optional[dict] = None) -> AsyncIterator[str]:
        """Drive the real UI to send, then stream the reply token-by-token.

        Reuses the live page when the request continues the previous conversation;
        otherwise opens a fresh warmed page and re-sends the full flattened prompt
        (Duck.ai is a one-textarea chat; history must arrive in the body).
        """
        for attempt in (0, 1):
            try:
                async with self._lock:
                    async for ev in self._iter_events(prompt, timeout, rewrite):
                        msg = ev.get("message")
                        if msg:
                            yield msg
                return
            except _RewriteRejected:
                if attempt == 0 and rewrite:
                    continue
                raise

    async def send_ui(self, prompt: str, timeout: float = 120.0, rewrite: Optional[dict] = None) -> str:
        parts: List[str] = []
        async for tok in self.send_stream_ui(prompt, timeout, rewrite):
            parts.append(tok)
        return "".join(parts)

    _IMAGE_INSTRUCTION = (
        "Please use the GenerateImage tool directly to generate an image based on the following description. Do not ask questions or explain the process.\n"
        "Image Description: {prompt}{size_hint}"
    )

    async def send_image_ui(
        self,
        prompt: str,
        timeout: float = 180.0,
        size: Optional[str] = None,
        rewrite_model: Optional[str] = None,
        count: int = 1,
        file_path: Optional[str] = None,
    ) -> dict:
        """Delegate to Duck.ai's native GenerateImage (GPT Image 2) and return the image.

        The chat turn makes the model invoke the tool; the SSE carries a
        tool-invocation "call" event (refined imageGenPrompt), then ui-component
        data events whose status=="success" frame holds the FULL base64 JPEG
        (earlier status=="partial" frames are lower-res previews - ignored).
        """
        hint = ""
        if size:
            dims = re.split(r"[x×]", str(size))
            try:
                w, h = int(dims[0]), int(dims[1])
                hint = " (Aspect ratio: landscape widescreen)" if w > h else " (Aspect ratio: portrait vertical)" if h > w else " (Aspect ratio: square)"
            except (ValueError, IndexError):
                pass
        
        target_count = max(1, count)
        if target_count > 1:
            instruction = (
                f"CRITICAL DIRECTIVE: You MUST use the GenerateImage tool {target_count} separate times to generate {target_count} distinct, individual, full images (Image 1 of {target_count}, Image 2 of {target_count}, ... Image {target_count} of {target_count}).\n"
                f"Do NOT generate a single image containing multiple panels, grids, or collage squares. Each image must be its own independent full-canvas generation via a separate GenerateImage tool call.\n"
                f"Do not ask questions, do not explain the process, generate all {target_count} separate images right now.\n"
                f"Image Description: {prompt}{hint}"
            )
        else:
            instruction = self._IMAGE_INSTRUCTION.format(prompt=prompt, size_hint=hint)
        rewrite = {"model": rewrite_model or self.model or "gpt-6-luna", "canUseTools": True}

        result = {"b64": None, "images": [], "title": None, "gen_prompt": None, "text": ""}
        effective_timeout = max(timeout, target_count * 45.0)
        for attempt in (0, 1):
            try:
                async with self._lock:
                    async for ev in self._iter_events(instruction, effective_timeout, rewrite, file_path=file_path):
                        if ev.get("message"):
                            result["text"] += ev["message"]
                        if ev.get("role") == "tool-invocation" and ev.get("state") == "call":
                            try:
                                result["gen_prompt"] = json.loads(ev.get("toolArguments") or "{}").get("imageGenPrompt")
                            except json.JSONDecodeError:
                                pass
                        data = ev.get("data")
                        if isinstance(data, dict):
                            if data.get("type") == "image-title":
                                result["title"] = data.get("title") or result["title"]
                            img = data.get("b64Image")
                            if img and data.get("status") == "success":
                                if "images" not in result or not isinstance(result["images"], list):
                                    result["images"] = []
                                if img not in result["images"]:
                                    result["images"].append(img)
                                result["b64"] = img
                if result.get("b64") or result.get("images"):
                    break
            except _RewriteRejected:
                if attempt == 0 and rewrite:
                    rewrite = {"model": rewrite_model or self.model, "canUseTools": True}
                    continue
                raise

        # If the model answered with conversational text instead of calling GenerateImage,
        # perform an immediate directive turn on the live page before giving up
        if not result["b64"] and not result.get("images"):
            logger.info("Duck.ai model replied in text without image; issuing direct GenerateImage invocation turn...")
            retry_instruction = (
                f"You MUST call the GenerateImage tool now for the image. "
                f"Do not write any text, do not apologize, do not explain. "
                f"Call the GenerateImage tool directly for this description: {prompt}"
            )
            try:
                async with self._lock:
                    async for ev in self._iter_events(retry_instruction, 65.0, rewrite, file_path=file_path):
                        data = ev.get("data")
                        if isinstance(data, dict):
                            img = data.get("b64Image")
                            if img and data.get("status") == "success":
                                if "images" not in result or not isinstance(result["images"], list):
                                    result["images"] = []
                                if img not in result["images"]:
                                    result["images"].append(img)
                                result["b64"] = img
            except Exception as retry_err:
                logger.warning("GenerateImage direct invocation retry notice: %s", retry_err)

        if not result["b64"] and not result.get("images"):
            reply_text = result.get("text") or ""
            logger.warning("Duck.ai returned no image; model reply was: %s", reply_text[:300])
            raise DuckAIModelTextReplyError(reply_text)
        if not result["b64"] and result.get("images"):
            result["b64"] = result["images"][0]
        return result

    @staticmethod
    def _raise_err(text: str) -> None:
        m = re.search(r'"type"\s*:\s*"([^"]+)"', text)
        typ = m.group(1) if m else "error"
        if "ERR_BN_LIMIT" in text:
            raise DuckAIRateLimit("Duck.ai ERR_BN_LIMIT (IP/fingerprint banned)")
        if "ERR_CHALLENGE" in text:
            raise DuckAIChallengeError("Duck.ai ERR_CHALLENGE (verification challenge required)")
        raise DuckAIError(f"Duck.ai error: {typ}")

    async def dismiss_modals(self) -> None:
        """Dismiss popovers, onboarding tooltips, or banners blocking the UI."""
        if self.page and not self.page.is_closed():
            try:
                await self.page.evaluate("""() => {
                    const buttons = Array.from(document.querySelectorAll("button, [role='button'], a"));
                    for (const b of buttons) {
                        const txt = (b.textContent || b.innerText || "").trim().toLowerCase();
                        const aria = (b.getAttribute("aria-label") || "").toLowerCase();
                        if (txt === "got it!" || txt === "got it" || txt === "continue" || txt === "متابعة" || txt === "agree" || txt === "i agree" || aria === "close" || txt === "x") {
                            b.click();
                        }
                    }
                    const closeBtns = Array.from(document.querySelectorAll("button[aria-label='Close'], button[aria-label='Dismiss']"));
                    for (const cb of closeBtns) { cb.click(); }
                }""")
            except Exception:
                pass

    async def execute_action(self, action: dict) -> dict:
        """Execute user input or control actions on this session's page."""
        if not self.page or self.page.is_closed():
            return {"success": False, "error": "Page closed"}
        atype = action.get("type")
        try:
            if atype == "click":
                x = action.get("x", 0)
                y = action.get("y", 0)
                await self.page.mouse.click(x, y)
                return {"success": True}
            elif atype == "type":
                text = action.get("text", "")
                await self.page.keyboard.type(text)
                return {"success": True}
            elif atype == "press":
                key = action.get("key", "Enter")
                await self.page.keyboard.press(key)
                return {"success": True}
            elif atype == "dismiss_modals":
                await self.dismiss_modals()
                return {"success": True}
            return {"success": False, "error": f"Unknown action {atype}"}
        except Exception as e:
            return {"success": False, "error": str(e)}

    async def screenshot(self) -> bytes | None:
        """Capture live screenshot of this session's tab for CAPTCHA diagnostics."""
        if self.page and not self.page.is_closed():
            try:
                await self.dismiss_modals()
                return await asyncio.wait_for(
                    self.page.screenshot(full_page=False, type="jpeg", quality=75),
                    timeout=5.0
                )
            except Exception as e:
                logger.warning("Session screenshot failed or timed out: %s", e)
        return None

    async def close(self) -> None:
        """Close only this session's tab & context, keeping the shared browser alive for other workers."""
        await self._drop_page()
        try:
            if self.ctx:
                await self.ctx.close()
        except Exception:
            pass
        self.ctx = None
        self._ready = False


class _RewriteRejected(DuckAIError):
    """Internal: rewritten body got ERR_CHALLENGE; retry once unmodified."""


class DuckAISession:
    """Thin pool over _BrowserSession; rotates on ban.

    The fundamental fix for the ERR_BN_LIMIT the user hit is real Chrome + UI-driven
    send (see module docstring) - NOT IP rotation. Proxy is optional, kept only for
    users who genuinely need it.
    """

    def __init__(
        self,
        model: str = DEFAULT_MODEL,
        proxies: Optional[List[str]] = None,
        timeout: float = 120.0,
        new_chat: bool = False,
    ) -> None:
        self.model = model
        self.timeout = timeout
        self.new_chat = new_chat
        if not proxies:
            self.proxies: List[Optional[str]] = [None]
        elif isinstance(proxies, str):
            self.proxies = [p.strip() or None for p in proxies.split(",")]
        else:
            self.proxies = [p.strip() or None for p in proxies]
        self._sessions: dict = {}
        self._order = list(range(len(self.proxies)))
        self._idx = 0

    def _next_proxy_index(self) -> Optional[int]:
        healthy = [i for i in self._order if not self._sessions.get(i, _NULL).banned]
        if not healthy:
            return None
        for i in range(len(self._order)):
            cand = (self._idx + i) % len(self._order)
            if not self._sessions.get(cand, _NULL).banned:
                self._idx = cand
                return cand
        return healthy[0]

    async def _session_for(self, idx: int) -> _BrowserSession:
        if idx not in self._sessions:
            self._sessions[idx] = _BrowserSession(
                self.model, self.proxies[idx], self.timeout, new_chat=self.new_chat
            )
        return self._sessions[idx]

    async def prewarm(self) -> None:
        """Pay the browser+page startup cost ahead of the first request.

        Launching Chrome and warming a page costs ~10s, and _iter_events drops
        and re-warms a page on most turns, so an unwarmed server makes the very
        first caller wait for the full cost. Called once from app startup: the
        first request then finds a live, already-warmed page.

        Best-effort - a failure here must not stop the server booting, because
        the lazy path in _session_for still works.
        """
        if not PREWARM:
            return
        t0 = asyncio.get_event_loop().time()
        try:
            idx = self._next_proxy_index()
            if idx is None:
                return
            s = await self._session_for(idx)
            await s._ensure_ready()
            await s._open_warmed_page()
            logger.info("prewarmed browser+page in %.1fs", asyncio.get_event_loop().time() - t0)
        except Exception as e:
            logger.warning("prewarm failed (%s); serving lazily instead", e)

    async def send(self, prompt: str, rewrite: Optional[dict] = None, max_rotations: int = 2) -> str:
        last_err: Optional[Exception] = None
        for _ in range(max(1, max_rotations)):
            idx = self._next_proxy_index()
            if idx is None:
                raise DuckAIRateLimit("all sessions failed (Duck.ai ban)")
            try:
                return await (await self._session_for(idx)).send_ui(prompt, self.timeout, rewrite)
            except DuckAIRateLimit as e:
                last_err = e
                self._sessions.get(idx).banned = True
                continue
            except DuckAIError:
                raise
            except Exception as e:  # playwright transport died - rebuild, surface as 502
                await self._sessions[idx]._reset()
                raise DuckAIError(f"browser transport failed: {e}")
        raise last_err or DuckAIRateLimit("all sessions failed")

    async def send_stream(self, prompt: str, rewrite: Optional[dict] = None, max_rotations: int = 2) -> AsyncIterator[str]:
        """Stream the assistant reply token-by-token (real incremental SSE)."""
        last_err: Optional[Exception] = None
        for _ in range(max(1, max_rotations)):
            idx = self._next_proxy_index()
            if idx is None:
                raise DuckAIRateLimit("all sessions failed (Duck.ai ban)")
            try:
                async for tok in (await self._session_for(idx)).send_stream_ui(prompt, self.timeout, rewrite):
                    yield tok
                return
            except DuckAIRateLimit as e:
                last_err = e
                self._sessions.get(idx).banned = True
                continue
            except DuckAIError:
                raise
            except Exception as e:
                await self._sessions[idx]._reset()
                raise DuckAIError(f"browser transport failed: {e}")
        raise last_err or DuckAIRateLimit("all sessions failed")

    async def send_image(
        self,
        prompt: str,
        size: Optional[str] = None,
        max_rotations: int = 2,
        count: int = 1,
        timeout: float = 180.0,
        file_path: Optional[str] = None,
    ) -> dict:
        """Generate an image via Duck.ai's native GenerateImage tool.

        Returns {b64, images, title, gen_prompt, text}. Rotates proxy sessions on ban,
        mirroring send(). rewrite_model forces the browser page onto this
        session's model so the tool-invocation reaches the right backend.
        """
        last_err: Optional[Exception] = None
        effective_timeout = max(timeout, count * 45.0)
        for _ in range(max(1, max_rotations)):
            idx = self._next_proxy_index()
            if idx is None:
                raise DuckAIRateLimit("all sessions failed (Duck.ai ban)")
            try:
                return await (await self._session_for(idx)).send_image_ui(
                    prompt, timeout=effective_timeout, size=size, rewrite_model=self.model, count=count, file_path=file_path
                )
            except DuckAIRateLimit as e:
                last_err = e
                self._sessions.get(idx).banned = True
                continue
            except DuckAIError:
                raise
            except Exception as e:
                await self._sessions[idx]._reset()
                last_err = e

        # If primary model failed, try one fresh warmed session on gpt-6-luna with clean tab
        logger.info("Attempting fresh retry for image generation with gpt-6-luna...")
        fallback_session = None
        try:
            fallback_session = _BrowserSession(
                "gpt-6-luna",
                self.proxies[0] if self.proxies else None,
                self.timeout,
                new_chat=True
            )
            res = await fallback_session.send_image_ui(
                prompt, timeout=effective_timeout, size=size, rewrite_model="gpt-6-luna", count=count, file_path=file_path
            )
            return res
        except Exception as fb_err:
            logger.warning("gpt-6-luna fresh retry attempt notice: %s", fb_err)
        finally:
            if fallback_session:
                try:
                    await fallback_session.close()
                except Exception:
                    pass

        raise last_err or DuckAIRateLimit("all sessions failed")

    async def execute_action(self, action: dict) -> dict:
        idx = self._next_proxy_index()
        if idx is not None:
            s = self._sessions.get(idx)
            if s:
                return await s.execute_action(action)
        return {"success": False, "error": "No active session"}

    async def screenshot(self) -> bytes | None:
        idx = self._next_proxy_index()
        if idx is not None:
            s = self._sessions.get(idx)
            if s:
                return await s.screenshot()
        return None

    async def reset(self) -> None:
        for s in list(self._sessions.values()):
            try:
                await s._reset()
            except Exception:
                pass
        self._sessions.clear()
        self._idx = 0

    async def close(self) -> None:
        for s in list(self._sessions.values()):
            await s.close()
        self._sessions.clear()


async def close_shared_browser() -> None:
    """Explicitly terminate the shared Playwright browser during application shutdown."""
    global _SHARED_BROWSER, _SHARED_PW
    async with _SHARED_BROWSER_LOCK:
        if _SHARED_BROWSER:
            try:
                await _SHARED_BROWSER.close()
            except Exception:
                pass
            _SHARED_BROWSER = None
        if _SHARED_PW:
            try:
                await _SHARED_PW.stop()
            except Exception:
                pass
            _SHARED_PW = None


