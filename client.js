/**
 * Browser half of Cite & ask.
 *
 * DSH 0.3 renders the selection bubble through the shipped `message-quotes`
 * cell and lets other plugins append actions to it through the list slot
 * `conversation.chat.selection-actions`. This module contributes one "Ask
 * about this" button there; the built-in Quote action stays untouched. The
 * question card is rendered as an absolutely positioned child of the
 * selection surface, so it is not clipped by the pill's `overflow: hidden`
 * and clicks inside it still count as inside the surface.
 */
window.__ModuleLoader__.load({
  id: 'dsh-cite-ask',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Locale namespace owned by this plugin. */
    const NS = 'citeAsk';
    /** Longest passage an answered question keeps. */
    const MAX_PASSAGE = 4000;
    /** Characters of the passage echoed back in the card. */
    const PREVIEW_CHARS = 220;
    /** Typed questions kept per Session while the surface is closed. */
    const MEMORY_LIMIT = 30;
    /** Ignore Enter this soon after a composition ends (Safari reports the closing Enter as plain). */
    const COMPOSITION_TAIL_MS = 80;

    /** English dictionary. */
    const en = {
      'action.ask': 'Ask about this',
      'compose.placeholder': 'What do you want to ask about this passage?',
      'compose.insert': 'Add question',
      'compose.send': 'Add & send',
      'compose.cancel': 'Cancel',
      'compose.hint': 'Enter adds it · Shift+Enter for a new line · Cmd/Ctrl+Enter adds and sends',
      'compose.truncated': 'Long passage: only the first 4000 characters were kept.',
      'compose.busy': 'Wait for the current message to finish before adding this.',
      'compose.failed': 'The composer did not accept the text. Try again.',
      'compose.failedPartial': 'The quote is already in the composer; only the question failed. Try again.',
      'entry': 'Question {n}: ',
      'label': 'Question',
    };

    /** Simplified Chinese dictionary. */
    const zh = {
      'action.ask': '就这段提问',
      'compose.placeholder': '针对这一段，你想问什么？',
      'compose.insert': '加入提问',
      'compose.send': '加入并发送',
      'compose.cancel': '取消',
      'compose.hint': 'Enter 加入 · Shift+Enter 换行 · ⌘/Ctrl+Enter 加入并发送',
      'compose.truncated': '内容较长，只保留了前 4000 个字符。',
      'compose.busy': '请等当前消息发送完成后再加入。',
      'compose.failed': '输入框没有接受这段文字，请重试。',
      'compose.failedPartial': '引用已经在输入框里了，只差问题没写进去，请再试一次。',
      'entry': '问题 {n}：',
      'label': '问题',
    };

    /**
     * Questions typed but not yet committed, keyed by Session and passage, so an
     * accidental click outside the card does not throw the text away.
     */
    const pendingQuestions = new Map();
    /** Passages whose quote was already placed in this Session (partial commit recovery). */
    const placedQuotes = new Set();
    /** Recent composition state, so an IME Enter never commits half a word. */
    let compositionActive = false;
    let compositionEndedAt = 0;

    const CSS = [
      '.ca-action{padding:5px 10px;border:0;border-radius:0;background:transparent;',
      'color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);white-space:nowrap;cursor:pointer}',
      '.ca-action:focus-visible{background:var(--dsw-alias-button-floating-hover)}',
      '.ca-action[aria-expanded="true"]{background:var(--dsw-alias-button-floating-hover)}',
      '.ca-card{position:absolute;z-index:20;box-sizing:border-box;width:340px;',
      'max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow-y:auto;',
      'display:flex;flex-direction:column;gap:8px;',
      'padding:10px;--dsw-elevation-stroke-color:var(--dsw-alias-border-l3);',
      'background:var(--dsw-alias-button-floating-fill);border-radius:12px;',
      'box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);',
      'font-family:inherit;text-align:start}',
      '.ca-passage{margin:0;padding-left:8px;border-left:2px solid var(--dsw-alias-state-business-primary);',
      'color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5;white-space:pre-wrap;',
      'word-break:break-word;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;user-select:none}',
      '.ca-note{font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);user-select:none}',
      '.ca-failed{font-size:11px;line-height:1.4;color:var(--dsw-alias-state-error-primary);user-select:none}',
      '.ca-input{box-sizing:border-box;width:100%;resize:none;padding:8px;border-radius:8px;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);',
      'color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.5;outline:none}',
      '.ca-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.ca-foot{display:flex;align-items:center;gap:6px}',
      '.ca-spacer{flex:1}',
      '.ca-ghost,.ca-submit{appearance:none;font-family:inherit;font-size:12px;line-height:1.4;padding:5px 10px;',
      'border-radius:7px;cursor:pointer;white-space:nowrap}',
      '.ca-ghost{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary)}',
      '.ca-submit{border:1px solid transparent;background:var(--dsw-alias-button-primary-fill);',
      'color:var(--dsw-alias-label-on-color)}',
      '.ca-submit:disabled{background:var(--dsw-alias-button-primary-dimmed);cursor:default}',
      '.ca-ghost:disabled{opacity:.5;cursor:default}',
      '.ca-submit:focus-visible,.ca-ghost:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '@media (hover:hover){.ca-action:hover{background:var(--dsw-alias-button-floating-hover)}',
      '.ca-ghost:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.ca-submit:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}',
    ].join('');

    /**
     * Normalize one selection for quoting: no CRLF, no trailing blanks, at most
     * two consecutive line breaks, bounded length.
     * @param raw - text read from the transcript selection.
     * @returns the passage text that goes into the composer and whether it was cut.
     */
    function normalizePassage(raw) {
      const text = String(raw)
        .replace(/\r\n?/gu, '\n')
        .replace(/[ \t]+$/gmu, '')
        .replace(/\n{3,}/gu, '\n\n')
        .trim();
      if (text.length <= MAX_PASSAGE) return { text, truncated: false };
      return { text: text.slice(0, MAX_PASSAGE).trimEnd(), truncated: true };
    }

    /**
     * @param text - passage text.
     * @returns the same passage as Markdown blockquote lines.
     */
    function asBlockquote(text) {
      return text.split('\n').map(line => (line.trim() === '' ? '>' : `> ${line}`)).join('\n');
    }

    /**
     * Next question number in an existing draft, so one message can carry
     * several quoted questions in order.
     * @param draft - current composer text.
     * @param label - localized question label.
     * @returns the next ordinal, starting at 1.
     */
    function nextIndex(draft, label) {
      if (typeof draft !== 'string' || draft === '') return 1;
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      const pattern = new RegExp(`(?:^|\\n)[ \\t]*${escaped}[ \\t]*(\\d+)`, 'gu');
      let next = 1;
      for (const match of draft.matchAll(pattern)) {
        const value = Number(match[1]);
        if (Number.isFinite(value) && value >= next) next = value + 1;
      }
      return next;
    }

    /**
     * Remember a typed question, keeping the newest {@link MEMORY_LIMIT} entries.
     * @param key - Session and passage identity.
     * @param text - current question text; empty removes the entry.
     */
    function remember(key, text) {
      pendingQuestions.delete(key);
      if (text.trim() === '') return;
      pendingQuestions.set(key, text);
      while (pendingQuestions.size > MEMORY_LIMIT) {
        const oldest = pendingQuestions.keys().next();
        if (oldest.done === true) break;
        pendingQuestions.delete(oldest.value);
      }
    }

    /**
     * Visible area for a card near the selection: the viewport intersected with
     * every ancestor that clips overflow, minus the composer seat on the bottom.
     * @param surface - the positioned selection surface element.
     * @returns visible bounds in viewport coordinates.
     */
    function visibleBounds(surface) {
      const view = window;
      const bounds = { left: 0, right: view.innerWidth, top: 0, bottom: view.innerHeight };
      for (let node = surface; node !== null && node !== document.documentElement; node = node.parentElement) {
        const style = view.getComputedStyle(node);
        if (/(auto|scroll|hidden|clip)/u.test(style.overflowX)) {
          const rect = node.getBoundingClientRect();
          bounds.left = Math.max(bounds.left, rect.left);
          bounds.right = Math.min(bounds.right, rect.right);
        }
        if (/(auto|scroll|hidden|clip)/u.test(style.overflowY)) {
          const rect = node.getBoundingClientRect();
          bounds.top = Math.max(bounds.top, rect.top);
          bounds.bottom = Math.min(bounds.bottom, rect.bottom);
        }
      }
      const root = surface.closest('[data-conversation-scroll]') ?? document;
      const composer = root.querySelector?.('[data-composer-seat]');
      if (composer !== null && composer !== undefined) {
        const rect = composer.getBoundingClientRect();
        if (rect.height > 0 && rect.top > bounds.top) bounds.bottom = Math.min(bounds.bottom, rect.top);
      }
      return bounds;
    }

    /**
     * Compute the card's position relative to the selection surface, inside the
     * transcript's visible (unclipped) area and above the composer seat when
     * possible. Caps the card height to the available space so its footer stays
     * reachable.
     * @param surface - the positioned selection surface element.
     * @param card - the question card element.
     * @returns left, top and maxHeight offsets inside the surface.
     */
    function cardOffsets(surface, card) {
      const margin = 8;
      const surfaceRect = surface.getBoundingClientRect();
      const cardWidth = card.getBoundingClientRect().width || 340;
      const naturalHeight = card.scrollHeight || card.getBoundingClientRect().height || 200;
      const bounds = visibleBounds(surface);
      const left = Math.max(bounds.left + margin, Math.min(surfaceRect.left, bounds.right - cardWidth - margin));
      const spaceBelow = bounds.bottom - margin - (surfaceRect.bottom + margin);
      const spaceAbove = (surfaceRect.top - margin) - (bounds.top + margin);
      let top;
      let maxHeight;
      if (naturalHeight <= spaceBelow || spaceBelow >= spaceAbove) {
        top = surfaceRect.bottom + margin;
        maxHeight = Math.max(80, spaceBelow);
      } else {
        const used = Math.min(naturalHeight, Math.max(80, spaceAbove));
        top = surfaceRect.top - margin - used;
        maxHeight = Math.max(80, spaceAbove);
      }
      return {
        left: left - surfaceRect.left,
        top: top - surfaceRect.top,
        maxHeight,
      };
    }
    /** @returns whether two offsets are the same. */
    function sameOffsets(left, right) {
      return left === right || (left !== null && right !== null
        && left.left === right.left && left.top === right.top && left.maxHeight === right.maxHeight);
    }

    /**
     * Render one "Ask about this" action inside the floating selection pill and,
     * while composing, the question card anchored under it.
     * @param props - selection callbacks and framework hooks for this Session.
     * @returns the action button, plus the card while composing.
     */
    function CiteAskAction(props) {
      const { dismiss, readText, clearSelection, inputActions, useInput, useSession, sessionId, t } = props;
      const enabled = useSession(session => !session.removed
        && (session.subagent === null || session.subagent.address.mode === 'continuable'));
      const phase = useInput(state => state.phase);
      const draft = useInput(state => state.draft);
      const [passage, setPassage] = React.useState(null);
      const [question, setQuestion] = React.useState('');
      const [notice, setNotice] = React.useState(null);
      const [quotePlaced, setQuotePlaced] = React.useState(false);
      const [offsets, setOffsets] = React.useState(null);
      const inputRef = React.useRef(null);
      const cardRef = React.useRef(null);
      const buttonRef = React.useRef(null);
      const cardId = React.useId();
      const focusedFor = React.useRef(null);
      const memoryKey = passage === null ? null : `${sessionId}\u0000${passage.text}`;

      React.useEffect(() => {
        if (!enabled) dismiss();
      }, [enabled, dismiss]);

      const composing = passage !== null;
      React.useLayoutEffect(() => {
        if (!composing) return;
        const card = cardRef.current;
        const surface = buttonRef.current?.closest('[data-text-interaction-surface]') ?? null;
        if (card === null || surface === null) return;
        const next = cardOffsets(surface, card);
        setOffsets(previous => (sameOffsets(previous, next) ? previous : next));
      }, [composing, passage]);

      React.useEffect(() => {
        if (!composing) return;
        let frame = 0;
        const schedule = () => {
          if (frame !== 0) return;
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            const card = cardRef.current;
            const surface = buttonRef.current?.closest('[data-text-interaction-surface]') ?? null;
            if (card === null || surface === null) return;
            const next = cardOffsets(surface, card);
            setOffsets(previous => (sameOffsets(previous, next) ? previous : next));
          });
        };
        schedule();
        let resize;
        if (typeof ResizeObserver === 'function') {
          resize = new ResizeObserver(schedule);
          if (cardRef.current !== null) resize.observe(cardRef.current);
          const surface = buttonRef.current?.closest('[data-text-interaction-surface]') ?? null;
          if (surface !== null) resize.observe(surface);
          const root = surface?.closest('[data-conversation-scroll]') ?? document;
          const composer = root.querySelector?.('[data-composer-seat]');
          if (composer !== null && composer !== undefined) resize.observe(composer);
        }
        window.addEventListener('resize', schedule);
        window.addEventListener('scroll', schedule, true);
        return () => {
          resize?.disconnect();
          window.removeEventListener('resize', schedule);
          window.removeEventListener('scroll', schedule, true);
          if (frame !== 0) window.cancelAnimationFrame(frame);
        };
      }, [composing, passage, notice, phase]);

      React.useEffect(() => {
        if (!composing || offsets === null) return;
        const input = inputRef.current;
        if (input === null) return;
        if (focusedFor.current === memoryKey) return;
        focusedFor.current = memoryKey;
        input.focus({ preventScroll: true });
        input.setSelectionRange(input.value.length, input.value.length);
      }, [composing, passage, offsets, memoryKey]);

      if (!enabled) return null;

      const writable = phase === 'plain';
      const refocus = () => {
        const input = inputRef.current;
        if (input === null) return;
        input.focus();
      };
      const askNow = () => {
        if (passage !== null) return;
        const raw = readText();
        if (raw === null) { dismiss(); return; }
        const normalized = normalizePassage(raw);
        if (normalized.text === '') { dismiss(); return; }
        const key = `${sessionId}\u0000${normalized.text}`;
        setPassage(normalized);
        setQuestion(pendingQuestions.get(key) ?? '');
        setNotice(null);
        setQuotePlaced(placedQuotes.has(key));
        setOffsets(null);
      };
      /**
       * @param text - composer text to splice in at the caret.
       * @returns whether the editor accepted it.
       */
      const write = (text) => {
        let span = inputActions.captureInsertion();
        if (inputActions.insertText(text, span)) return true;
        span = inputActions.captureInsertion();
        return inputActions.insertText(text, span);
      };
      /**
       * Write the pending passage and question into the composer.
       * @param send - submit the message once the text landed.
       */
      const commit = (send) => {
        const body = question.trim();
        if (passage === null || body === '' || !writable) return;
        const entry = t('entry', { n: String(nextIndex(draft, t('label'))) }) + body;
        const separator = draft === '' ? '' : '\n\n';
        let placed = quotePlaced;
        if (!placed) {
          placed = inputActions.insertQuote(passage.text);
          if (placed) {
            setQuotePlaced(true);
            if (memoryKey !== null) placedQuotes.add(memoryKey);
          }
        }
        const written = placed
          ? write(`\n\n${entry}`)
          : write(`${separator}${asBlockquote(passage.text)}\n\n${entry}`);
        if (!written) {
          setNotice(placed ? 'compose.failedPartial' : 'compose.failed');
          refocus();
          return;
        }
        if (memoryKey !== null) {
          pendingQuestions.delete(memoryKey);
          placedQuotes.delete(memoryKey);
        }
        clearSelection();
        dismiss();
        if (send) inputActions.submit();
      };
      const cancel = () => {
        if (memoryKey !== null) pendingQuestions.delete(memoryKey);
        dismiss();
      };
      /** @returns whether the key press belongs to an IME composition. */
      const composingKey = (event) => {
        const native = event.nativeEvent;
        if (compositionActive) return true;
        if (native !== undefined && (native.isComposing === true || native.keyCode === 229)) return true;
        return Date.now() - compositionEndedAt < COMPOSITION_TAIL_MS;
      };

      const style = h('style', null, CSS);
      const noticeLine = notice === null
        ? null
        : h('div', { className: 'ca-failed', role: 'alert' }, t(notice));

      const button = h('button', {
        ref: buttonRef,
        type: 'button',
        className: 'ca-action',
        'aria-expanded': composing,
        'aria-controls': composing ? cardId : undefined,
        'aria-haspopup': 'dialog',
        onPointerDown: event => { event.preventDefault() },
        onClick: askNow,
      }, t('action.ask'));

      if (!composing) {
        return h(React.Fragment, null, style, button);
      }

      const preview = passage.text.length > PREVIEW_CHARS
        ? `${passage.text.slice(0, PREVIEW_CHARS).trimEnd()}…`
        : passage.text;
      const canWrite = writable && question.trim() !== '';
      const card = h('div', {
        ref: cardRef,
        id: cardId,
        className: 'ca-card',
        role: 'dialog',
        'aria-label': t('action.ask'),
        style: {
          left: offsets === null ? 0 : offsets.left,
          top: offsets === null ? 0 : offsets.top,
          maxHeight: offsets === null ? 'calc(100vh - 16px)' : offsets.maxHeight,
          visibility: offsets === null ? 'hidden' : undefined,
        },
        onPointerDown: (event) => {
          const target = event.target;
          if (target !== null && typeof target.closest === 'function' && target.closest('textarea') !== null) return;
          event.preventDefault();
        },
      },
        h('div', { className: 'ca-passage' }, preview),
        passage.truncated ? h('div', { className: 'ca-note' }, t('compose.truncated')) : null,
        h('textarea', {
          ref: inputRef,
          className: 'ca-input',
          rows: 3,
          value: question,
          placeholder: t('compose.placeholder'),
          'aria-label': t('compose.placeholder'),
          onChange: (event) => {
            setQuestion(event.target.value);
            setNotice(null);
            if (memoryKey !== null) remember(memoryKey, event.target.value);
          },
          onCompositionStart: () => { compositionActive = true },
          onCompositionEnd: () => {
            compositionActive = false;
            compositionEndedAt = Date.now();
          },
          onKeyDown: (event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            if (composingKey(event)) return;
            event.preventDefault();
            commit(event.metaKey || event.ctrlKey);
          },
        }),
        noticeLine,
        writable ? null : h('div', { className: 'ca-note', role: 'status' }, t('compose.busy')),
        h('div', { className: 'ca-note' }, t('compose.hint')),
        h('div', { className: 'ca-foot' },
          h('button', { type: 'button', className: 'ca-ghost', onClick: cancel }, t('compose.cancel')),
          h('span', { className: 'ca-spacer' }),
          h('button', {
            type: 'button',
            className: 'ca-ghost',
            disabled: !canWrite,
            onClick: () => { commit(true) },
          }, t('compose.send')),
          h('button', {
            type: 'button',
            className: 'ca-submit',
            disabled: !canWrite,
            onClick: () => { commit(false) },
          }, t('compose.insert')),
        ),
      );
      return h(React.Fragment, null, style, button, card);
    }

    return {
      inject: ['slots', 'locale'],
      /**
       * @param ctx - Client root context owning the dictionaries and the
       * additive selection action registration.
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'cite-ask: dictionaries');
        ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register({
          name: 'conversation.chat.selection-actions',
          id: 'cite-ask',
          order: 10,
          locale: NS,
        }, CiteAskAction));
      },
    };
  },
});
