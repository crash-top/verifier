/* CrashTop verifier page: reads the form or the shared link, runs the chain replay in a
   worker, and renders the report with text nodes only. No network, no storage. */
(function () {
  'use strict';

  var V = window.CTVerify;
  var CHAINS = Array.isArray(window.CT_CHAINS) ? window.CT_CHAINS.slice() : [];
  var worker = null;
  var runId = 0;
  var shared = null;
  var fromLink = false;

  function $(id) { return document.getElementById(id); }

  function text(node, value) {
    node.textContent = value == null ? '' : String(value);
  }

  function el(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = String(value);
    return node;
  }

  function count(value) { return Number(value).toLocaleString('en-US'); }

  function times(value) {
    return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00d7';
  }

  function readParams() {
    var raw = (location.hash && location.hash.length > 1)
      ? location.hash.slice(1)
      : (location.search ? location.search.slice(1) : '');
    var out = {};
    raw.split('&').forEach(function (pair) {
      if (!pair) return;
      var at = pair.indexOf('=');
      var key = at < 0 ? pair : pair.slice(0, at);
      var value = at < 0 ? '' : pair.slice(at + 1);
      try {
        out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
      } catch (err) { /* a malformed pair is ignored rather than breaking the page */ }
    });
    return out;
  }

  function fillChainSelect() {
    var select = $('chain');
    CHAINS.slice()
      .sort(function (a, b) { return Number(b.id) - Number(a.id); })
      .forEach(function (chain) {
        if (!chain || chain.id == null) return;
        var option = document.createElement('option');
        option.value = String(chain.id);
        text(option, 'Chain ' + chain.id + (chain.length ? ' (' + count(chain.length) + ' rounds)' : ''));
        select.appendChild(option);
      });
  }

  function setStatus(message, bad) {
    text($('status'), message);
    $('status').className = 'status' + (bad ? ' is-bad' : '');
  }

  function setBusy(busy) {
    $('run').disabled = busy;
    text($('run'), busy ? 'Verifying\u2026' : 'Verify round');
  }

  function readForm() {
    var shown = $('shown').value.trim().replace(/[x\u00d7]$/i, '').replace(/,/g, '').trim();
    return {
      hash: V.normHex($('hash').value),
      round: Number($('round').value.trim().replace(/^#/, '').replace(/,/g, '')),
      rows: $('rows').value.trim() === '' ? 10 : Number($('rows').value),
      chain: $('chain').value ? Number($('chain').value) : null,
      seed: V.normHex($('seed').value),
      salt: V.normHex($('salt').value),
      terminal: V.normHex($('terminal').value),
      result: shown === '' ? null : Number(shown)
    };
  }

  /* Returns the field to correct and what to do about it. */
  function validate(job) {
    if (!Number.isSafeInteger(job.round) || job.round < 1) return ['round', 'Enter the round number shown in the game.'];
    if (!V.isHex64(job.hash)) return ['hash', 'The round hash needs 64 characters, using 0\u20139 and a\u2013f.'];
    if ($('seed').value.trim() && !V.isHex64(job.seed)) return ['seed', 'The server seed needs 64 characters, using 0\u20139 and a\u2013f.'];
    if (job.result !== null && !Number.isFinite(job.result)) return ['shown', 'Enter the result as a number, such as 6.30.'];
    if (!Number.isInteger(job.rows) || job.rows < 1 || job.rows > 50) return ['rows', 'Choose between 1 and 50 rounds to replay.'];
    if ($('salt').value.trim() && !V.isHex64(job.salt)) return ['salt', 'The chain salt needs 64 characters, using 0\u20139 and a\u2013f.'];
    if ($('terminal').value.trim() && !V.isHex64(job.terminal)) return ['terminal', 'The chain anchor needs 64 characters, using 0\u20139 and a\u2013f.'];
    return null;
  }

  function clearInvalid() {
    Array.prototype.forEach.call(document.querySelectorAll('[aria-invalid]'), function (node) {
      node.removeAttribute('aria-invalid');
    });
  }

  function stopWorker() {
    if (worker) worker.terminate();
    worker = null;
  }

  function run() {
    var job = readForm();
    var problem = validate(job);
    clearInvalid();
    if (problem) {
      var field = $(problem[0]);
      field.setAttribute('aria-invalid', 'true');
      var fold = field.closest('details');
      if (fold) fold.open = true;
      field.focus();
      setStatus(problem[1], true);
      return;
    }

    stopWorker();
    var id = ++runId;
    setBusy(true);
    setStatus('Hashing back to the anchor\u2026');

    job.chains = CHAINS;
    /* The landscape draws more rounds than the table lists, so the replay always covers it. */
    var listed = job.rows;
    job.rows = Math.max(job.rows, window.CTCertificate.ridges);
    /* A chain missing from the list has no option to select, so its id comes from the link. */
    if (job.chain == null && shared && shared.hash === job.hash) job.chain = shared.chain;

    function finish(report) {
      if (id !== runId) return;
      stopWorker();
      setBusy(false);
      setStatus('');
      job.rows = listed;
      render(report || { fatal: 'The verifier returned no result.' }, job);
    }

    /* Browsers refuse a worker when the page is opened as a file from disk. The same code
       then runs here, after the busy state has painted. */
    function runHere() {
      setTimeout(function () {
        if (id !== runId) return;
        var report;
        try { report = V.verifyRound(job); }
        catch (err) { report = { fatal: String((err && err.message) || 'The verifier failed.') }; }
        finish(report);
      }, 30);
    }

    try { worker = new Worker('worker.js?v=2'); }
    catch (err) { runHere(); return; }

    worker.onmessage = function (event) {
      if (id !== runId) return;
      var message = event.data || {};
      if (message.type === 'progress') {
        var total = Math.max(1, Number(message.total) || 1);
        setStatus('Hashing back to the anchor\u2026 ' + Math.round((Number(message.done) / total) * 100) + '%');
      }
      if (message.type === 'result') finish(message.result);
    };
    worker.onerror = function () {
      if (id !== runId) return;
      stopWorker();
      runHere();
    };
    worker.postMessage(job);
  }

  function render(report, job) {
    var full = !report.fatal && !report.pending;
    var state = report.pending ? 'wait' : report.ok ? 'ok' : 'bad';
    var sealed = state === 'ok' && report.computed != null;
    var chain = report.chain || {};
    var from = chain.id != null ? 'published chain ' + chain.id : 'the chain you entered';

    text($('title'), state === 'wait' ? 'Not published yet' : state === 'ok' ? 'Verified' : 'Not verified');
    if (sealed) {
      text($('lead'), 'Round ' + count(report.round) + ' crashed at');
      text($('value'), times(report.computed));
      $('value').style.setProperty('--length', times(report.computed).length);
      text($('after'), 'Its seed produces that result, and its hash belongs to ' + from + '.');
    } else {
      text($('lead'), report.pending || report.fatal || (report.ok
        ? 'The hash of round ' + count(report.round) + ' belongs to ' + from + '. Add the server seed to replay its result and seal this certificate.'
        : 'No certificate can be issued for round ' + count(report.round) + '.'));
    }
    $('value').hidden = $('after').hidden = $('foil').hidden = !sealed;
    $('hashLine').replaceChildren(hex(job.hash));

    var faults = $('faults');
    faults.replaceChildren();
    if (state === 'bad') (report.checks || []).forEach(function (check) {
      if (!check.ok) faults.appendChild(el('li', null, check.text));
    });
    faults.hidden = !faults.children.length;

    $('foot').hidden = !sealed;
    $('print').hidden = !sealed;
    if (sealed) {
      renderSignatures(report, job);
      window.CTCertificate.qr($('qr'), address(job));
      window.CTCertificate.seal($('sealLines'), 'Round ' + count(report.round), chain.id != null ? 'Hash chain ' + chain.id : 'Hash chain');
    }
    var drawn = full ? (report.rows || []).map(function (row) { return row.result; }) : [];
    text($('caption'), !drawn.length ? '' : drawn.length === 1 ? 'This round, replayed from the chain'
      : 'This round in front of the ' + (drawn.length - 1) + ' before it, all replayed from the chain');
    $('caption').hidden = !drawn.length;

    if (full) {
      renderChecks(report.checks || []);
      renderNotes(report.notes || []);
      renderFacts(report, job);
      renderRows(report, job.rows);
    }
    $('form').hidden = true;
    $('printed').hidden = false;
    $('after-actions').hidden = false;
    $('stub').hidden = !full;
    $('results').hidden = !full || !(report.rows || []).length;

    sheet(state, drawn, sealed);
    if (!fromLink) $('sheet').focus({ preventScroll: true });
    if (!fromLink) $('sheet').scrollIntoView({ block: 'nearest' });
    fromLink = false;
  }

  /* Sets the state of the card and draws its landscape, now and again whenever it is resized. */
  var current = null;
  function sheet(state, results, sealed) {
    current = { state: state, results: results };
    $('sheet').setAttribute('data-state', state);
    $('sheet').classList.toggle('is-sealed', !!sealed);
    $('sheet').classList.remove('is-fresh');
    void $('sheet').offsetWidth;
    if (state !== 'blank') $('sheet').classList.add('is-fresh');
    $('landscape').hidden = !results.length;
    drawnWidth = $('landscape').clientWidth;
    window.CTCertificate.landscape($('landscape'), results, state, true);
  }

  var drawnWidth = 0;
  function redraw() {
    var width = $('landscape').clientWidth;
    if (!current || width === drawnWidth) return;
    drawnWidth = width;
    window.CTCertificate.landscape($('landscape'), current.results, current.state, false);
  }

  /* The address in the QR code is always the official one, even on a copy opened from disk. */
  function address(job) {
    var parts = ['round=' + job.round];
    if (job.chain != null) parts.push('chain=' + job.chain);
    parts.push('hash=' + job.hash);
    if (job.seed) parts.push('seed=' + job.seed);
    if (job.salt) parts.push('salt=' + job.salt);
    if (job.terminal) parts.push('terminal=' + job.terminal);
    if (job.result != null) parts.push('result=' + job.result.toFixed(2));
    return 'https://crash-top.github.io/verifier/#' + parts.join('&');
  }

  /* Each signature is the value that settled the check, not a name. */
  function renderSignatures(report, job) {
    var list = $('signatures');
    list.replaceChildren();
    function sign(value, meaning) {
      var item = el('div');
      item.append(el('dt', null, value), el('dd', null, meaning));
      list.appendChild(item);
    }
    sign(job.seed.slice(0, 12), 'Seed hashes to the round hash');
    sign(report.chain.terminalHash.slice(0, 12), count(report.index) + (report.index === 1 ? ' hash' : ' hashes') + ' back to this anchor');
    sign(times(report.computed), job.result == null ? 'Replayed from the seed' : 'Replayed, and equal to the result shown');
  }

  function renderChecks(checks) {
    var list = $('checks');
    list.replaceChildren();
    checks.forEach(function (check) {
      var item = el('li', check.ok ? 'ok' : 'bad');
      item.append(el('b', null, check.ok ? 'Passed' : 'Failed'), el('span', null, check.text));
      list.appendChild(item);
    });
  }

  function renderNotes(notes) {
    var list = $('notes');
    list.replaceChildren();
    notes.forEach(function (note) { list.appendChild(el('li', null, note)); });
  }

  function hex(value) {
    var node = el('span', 'hex');
    for (var i = 0; i < value.length; i += 4) node.appendChild(el('span', null, value.slice(i, i + 4)));
    return node;
  }

  function copyButton(label, value) {
    var button = el('button', 'copy', 'Copy');
    button.type = 'button';
    button.setAttribute('aria-label', 'Copy ' + label.toLowerCase());
    button.addEventListener('click', function () {
      function show(message) {
        text(button, message);
        setTimeout(function () { text(button, 'Copy'); }, 1600);
      }
      if (!navigator.clipboard) { show('Select it'); return; }
      navigator.clipboard.writeText(value).then(function () { show('Copied'); }, function () { show('Select it'); });
    });
    return button;
  }

  function fact(label, value, action) {
    var row = el('div', 'fact');
    var body = el('dd', 'value');
    body.append(value);
    row.append(el('dt', null, label), body);
    if (action) {
      var side = el('dd', 'do');
      side.append(action);
      row.append(side);
    }
    $('facts').appendChild(row);
  }

  function renderFacts(report, job) {
    var chain = report.chain || {};
    $('facts').replaceChildren();
    fact('Round hash', hex(report.hash), copyButton('Round hash', report.hash));
    if (job.seed) fact('Server seed', hex(job.seed), copyButton('Server seed', job.seed));
    if (chain.terminalHash) fact('Chain anchor', hex(chain.terminalHash), copyButton('Chain anchor', chain.terminalHash));
    if (chain.salt) fact('Chain salt', hex(chain.salt), copyButton('Chain salt', chain.salt));
    if (chain.saltHeight) {
      var link = el('a', null, 'Bitcoin block ' + count(chain.saltHeight));
      link.href = 'https://www.blockchain.com/explorer/blocks/btc/' + encodeURIComponent(chain.saltHeight);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      fact('Salt source', link);
    }
    if (chain.committedAt) {
      var date = new Date(chain.committedAt);
      fact('Committed', Number.isNaN(date.getTime()) ? chain.committedAt : date.toLocaleString('en-GB', {
        day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
      }) + ' UTC');
    }
  }

  function renderRows(report, listed) {
    var body = $('rowBody');
    body.replaceChildren();
    report.rows.slice(0, listed).forEach(function (row) {
      var tr = el('tr', row.round === report.round ? 'is-subject' : '');
      tr.append(
        el('td', 'round', count(row.round)),
        el('td', 'result num', times(row.result)),
        el('td', 'hash', row.hash),
        el('td', 'index num', row.chainIndex == null ? '' : count(row.chainIndex))
      );
      body.appendChild(tr);
    });
  }

  function showBlank() {
    text($('title'), 'Verify a round');
    text($('lead'), 'Enter a round as the game showed it. If its seed, hash and result agree with the published chain, this card becomes its sealed certificate.');
    $('value').hidden = $('after').hidden = $('faults').hidden = $('foil').hidden = true;
    $('form').hidden = false;
    $('printed').hidden = true;
    $('after-actions').hidden = true;
    $('stub').hidden = true;
    sheet('blank', [], false);
  }

  function reset() {
    runId += 1;
    stopWorker();
    setBusy(false);
    clearInvalid();
    $('form').reset();
    setStatus('');
    shared = null;
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    showBlank();
    $('round').focus();
  }

  function prefill() {
    var params = readParams();
    $('form').reset();
    ['round', 'hash', 'seed', 'salt', 'terminal', 'rows'].forEach(function (name) {
      if (params[name]) document.getElementById(name).value = params[name].trim();
    });
    if (params.result && Number.isFinite(Number(params.result))) $('shown').value = params.result.trim();
    if (params.chain) {
      var wanted = String(params.chain).trim();
      Array.prototype.some.call($('chain').options, function (option) {
        if (option.value !== wanted) return false;
        $('chain').value = wanted;
        return true;
      });
    }
    var chainId = params.chain ? Number(params.chain) : NaN;
    shared = params.hash
      ? { hash: V.normHex(params.hash), chain: Number.isSafeInteger(chainId) && chainId > 0 ? chainId : null }
      : null;
    return params;
  }

  function open() {
    var params = prefill();
    showBlank();
    if (params.hash && params.round) {
      fromLink = true;
      run();
    }
  }

  function start() {
    fillChainSelect();
    $('form').addEventListener('submit', function (event) {
      event.preventDefault();
      run();
    });
    /* The hash fields can wrap but still behave like one-line inputs. */
    $('form').addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName !== 'TEXTAREA' || event.isComposing) return;
      event.preventDefault();
      run();
    });
    $('clear').addEventListener('click', reset);
    $('another').addEventListener('click', reset);
    $('edit').addEventListener('click', function () {
      showBlank();
      $('round').focus();
    });
    $('print').addEventListener('click', function () { window.print(); });

    if (window.ResizeObserver) {
      var waiting = false;
      new ResizeObserver(function () {
        if (waiting) return;
        waiting = true;
        requestAnimationFrame(function () { waiting = false; redraw(); });
      }).observe($('sheet'));
    }
    function shine(x, y) {
      $('foil').style.setProperty('--turn', (x * 0.3 + y * 0.45).toFixed(1) + 'deg');
    }
    $('sheet').addEventListener('pointermove', function (event) { shine(event.clientX, event.clientY); });
    window.addEventListener('scroll', function () { shine(window.scrollY, window.scrollY); }, { passive: true });
    /* A second link opened in the same tab changes only the fragment and never reloads. */
    window.addEventListener('hashchange', open);
    open();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
