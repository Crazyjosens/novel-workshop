/**
 * Pure character knowledge ledger for Novel Workshop.
 *
 * The caller supplies the effective memory records in chapter order (normally
 * `memory.priorRecordsFor`). This module never calls a model and never writes
 * storage. It merges characters only by explicit name/alias declarations,
 * inherits scalar fields item by item, keeps structured knowledge/corrections
 * as history, and keeps reader knowledge, objective facts and author plans
 * separate from what a character knows.
 */
const SCALAR_FIELDS = ['state', 'location', 'emotion', 'goal', 'relationships'];
const TRACKED_FIELDS = ['state', 'location', 'emotion', 'goal', 'relationships', 'recentAppearance', 'knowledge'];
const KNOWLEDGE_MODES = new Set(['known', 'misbelief', 'suspect', 'secret']);
const KNOWLEDGE_VIAS = new Set(['witness', 'relayed', 'inferred', 'other']);
const RETRACT_STATUSES = new Set(['cleared', 'retracted', 'dismissed', 'revoked', 'invalid', 'inactive']);
const INACTIVE_STATUSES = new Set([...RETRACT_STATUSES, 'corrected', 'superseded']);
const SKIPPED_RECORD_STATUSES = new Set(['failed', 'empty', 'invalid', 'stale']);
function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function asText(value, max = 4000) {
    if (value === null || value === undefined)
        return '';
    if (typeof value === 'string')
        return value.replace(/\s+/g, ' ').trim().slice(0, max);
    if (typeof value === 'number' || typeof value === 'boolean')
        return String(value).slice(0, max);
    if (Array.isArray(value)) {
        return value.map((entry) => asText(entry, max)).filter(Boolean).join('；').slice(0, max);
    }
    return '';
}
function displayToken(value) {
    return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
}
function tokenKey(value) {
    return displayToken(value).toLowerCase();
}
function asTokenList(value) {
    if (value === null || value === undefined)
        return [];
    const raw = Array.isArray(value)
        ? value
        : (typeof value === 'string' ? value.split(/[，,、;；\r\n]+/) : []);
    const out = [];
    const seen = new Set();
    for (const entry of raw) {
        if (typeof entry !== 'string')
            continue;
        const display = displayToken(entry);
        if (!display)
            continue;
        const key = tokenKey(display);
        if (seen.has(key))
            continue;
        seen.add(key);
        out.push(display);
    }
    return out;
}
function asReferenceList(value) {
    if (value === null || value === undefined)
        return [];
    const raw = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[，,、;；\r\n]+/) : []);
    const out = [];
    for (const entry of raw) {
        if (typeof entry !== 'string')
            continue;
        const text = entry.trim();
        if (text && !out.includes(text))
            out.push(text);
    }
    return out;
}
function uniqueTexts(values) {
    const out = [];
    const seen = new Set();
    for (const value of values) {
        const text = asText(value, 2000);
        if (!text || seen.has(text))
            continue;
        seen.add(text);
        out.push(text);
    }
    return out;
}
function isTrackedField(value) {
    return TRACKED_FIELDS.includes(value);
}
function parseLegacyCharacterString(value) {
    const parts = value.split(/[｜|]/).map((part) => part.trim());
    if (parts.length === 0 || !parts[0])
        return null;
    if (parts.length === 1)
        return { name: parts[0], state: '', knowledge: '', relationships: '' };
    return {
        name: parts[0],
        state: parts[1] || '',
        knowledge: parts[2] || '',
        relationships: parts.slice(3).join('；'),
    };
}
function normalizeRows(records, options, warnings) {
    const source = Array.isArray(records) ? records : [];
    const rawRows = [];
    source.forEach((record, index) => {
        if (!isObject(record))
            return;
        const status = asText(record.status, 30).toLowerCase();
        if (SKIPPED_RECORD_STATUSES.has(status) || record.valid === false
            || record.effective === false || record.obsolete === true || record.invalid === true) {
            warnings.push(`跳过无效记忆记录：${asText(record.chapterId, 80) || `#${index + 1}`}。`);
            return;
        }
        const numericOrder = Number(record.order);
        const order = Number.isFinite(numericOrder) && numericOrder > 0 ? numericOrder : index + 1;
        rawRows.push({
            record,
            index,
            order,
            chapterId: asText(record.chapterId, 80),
            title: asText(record.title, 200),
            versionId: asText(record.versionId, 120),
            versionKind: asText(record.versionKind, 40),
        });
    });
    rawRows.sort((left, right) => left.order - right.order || left.index - right.index);
    let rows = rawRows;
    const targetOrder = Number(options.targetOrder);
    const targetChapterId = asText(options.targetChapterId, 80);
    if (Number.isFinite(targetOrder) && targetOrder > 0) {
        rows = rows.filter(row => row.order < targetOrder && (!targetChapterId || row.chapterId !== targetChapterId));
    }
    else if (targetChapterId) {
        const targetIndex = rows.findIndex(row => row.chapterId === targetChapterId);
        if (targetIndex >= 0)
            rows = rows.slice(0, targetIndex);
    }
    const firstIndexByChapter = new Map();
    const lastIndexByChapter = new Map();
    rows.forEach((row, index) => {
        if (!row.chapterId)
            return;
        if (!firstIndexByChapter.has(row.chapterId))
            firstIndexByChapter.set(row.chapterId, index);
        lastIndexByChapter.set(row.chapterId, index);
    });
    const markDuplicate = (row) => { row.duplicateChapter = true; };
    rows = rows.filter((row, index) => {
        if (!row.chapterId)
            return true;
        const lastIndex = lastIndexByChapter.get(row.chapterId);
        if (lastIndex !== undefined && lastIndex !== index) {
            warnings.push(`章节 ${row.chapterId} 有多条记忆记录，采用目录顺序中的最后一条并标待核；请核对有效版本。`);
            return false;
        }
        if (firstIndexByChapter.get(row.chapterId) !== index)
            markDuplicate(row);
        return true;
    });
    for (const row of rows) {
        const recheck = row.record.needsRecheck === true || row.record.versionMismatch === true
            || row.record.versionMissing === true || Boolean(asText(row.record.staleReason, 300));
        if (recheck) {
            row.needsVerification = true;
            row.verificationReason = asText(row.record.staleReason, 300) || '记录标记为待核或版本不匹配';
            warnings.push(`章节 ${row.chapterId || `#${row.order}`} 的记忆标有待核（${row.verificationReason}），相关人物未当作已生效事实。`);
        }
    }
    return rows;
}
function makeSource(row, item, quoteOverride) {
    const raw = isObject(item?.source) ? item.source : {};
    const quoteInput = quoteOverride !== undefined ? quoteOverride : (raw.quote !== undefined ? raw.quote : item?.quote);
    const quote = asText(quoteInput, 400);
    const source = {
        chapterId: row.chapterId,
        order: row.order,
        title: row.title,
        versionId: row.versionId || asText(raw.versionId, 120),
        versionKind: row.versionKind || asText(raw.versionKind, 40),
        itemId: asText(item?.id, 120),
        origin: asText(item?.origin, 40) || 'ai',
        verified: raw.verified === true,
    };
    if (quote)
        source.quote = quote;
    const note = asText(raw.note, 300);
    if (note)
        source.note = note;
    if (raw.quoteRejected === true)
        source.quoteRejected = true;
    return source;
}
function makeKnowledgeSource(row, item, rawKnowledge) {
    const merged = {
        ...item,
        ...rawKnowledge,
        id: rawKnowledge.id !== undefined ? rawKnowledge.id : item.id,
        origin: rawKnowledge.origin || item.origin,
        source: isObject(rawKnowledge.source) ? rawKnowledge.source : item.source,
    };
    if (rawKnowledge.quote === undefined && isObject(merged.source) && merged.source.quote !== undefined) {
        merged.quote = merged.source.quote;
    }
    return makeSource(row, merged);
}
function collectSection(rows, section) {
    const out = [];
    for (const row of rows) {
        const list = Array.isArray(row.record[section]) ? row.record[section] : [];
        list.forEach((raw, index) => {
            const item = isObject(raw) ? raw : (typeof raw === 'string' ? { text: raw } : null);
            if (!item || item.valid === false || item.associationPending)
                return;
            const text = asText(item.text ?? item.fact, 1000);
            if (!text)
                return;
            const source = makeSource(row, item, item.quote);
            out.push({
                id: asText(item.id, 120) || `${row.chapterId || row.order}:${section}:${index}`,
                factId: asText(item.factId, 120),
                text,
                fact: text,
                chapterId: row.chapterId,
                order: row.order,
                versionId: row.versionId,
                title: row.title,
                quote: asText(source.quote, 400),
                verified: source.verified === true,
                origin: asText(item.origin, 40) || 'ai',
                source,
            });
        });
    }
    return out;
}
function emptyFields() {
    const fields = {};
    for (const key of TRACKED_FIELDS)
        fields[key] = { status: 'unrecorded', value: null, source: null };
    return fields;
}
/**
 * Reconcile effective memory records into per-character ledgers.
 *
 * options:
 * - targetChapterId / targetOrder: ignore records at or after the target chapter.
 * - blueprintCharacters: author-plan characters ({name, aliases}) used only for
 *   explicit alias matching / canonical naming, never as happened facts.
 * - planCharacters / authorCharacters: accepted aliases for blueprintCharacters.
 */
export function reconcileCharacters(records, options = {}) {
    const opts = isObject(options) ? options : {};
    const warnings = [];
    const rows = normalizeRows(records, opts, warnings);
    const planInput = Array.isArray(opts.blueprintCharacters)
        ? opts.blueprintCharacters
        : (Array.isArray(opts.planCharacters) ? opts.planCharacters : (Array.isArray(opts.authorCharacters) ? opts.authorCharacters : []));
    const planCharacters = planInput.filter((item) => isObject(item) && displayToken(item.name));
    const tokens = new Map();
    function registerToken(raw, rank) {
        const display = displayToken(raw);
        if (!display)
            return '';
        const key = tokenKey(display);
        const existing = tokens.get(key);
        if (!existing)
            tokens.set(key, { display, rank });
        else if (rank < existing.rank)
            existing.rank = rank;
        return key;
    }
    function displayOf(key) {
        return tokens.get(key)?.display || key;
    }
    function rankOf(key) {
        return tokens.get(key)?.rank ?? Number.MAX_SAFE_INTEGER;
    }
    const planNameIndex = new Map();
    const planDuplicateNames = new Set();
    const declarations = [];
    planCharacters.forEach((plan, planIndex) => {
        const name = displayToken(plan.name);
        const nameKey = registerToken(name, 1_000_000 + planIndex * 1000);
        if (!nameKey)
            return;
        if (planNameIndex.has(nameKey)) {
            planDuplicateNames.add(nameKey);
        }
        else {
            planNameIndex.set(nameKey, planIndex);
        }
        const aliases = asTokenList(plan.aliases ?? plan.alias).filter(alias => tokenKey(alias) !== nameKey);
        aliases.forEach((alias, aliasIndex) => {
            const aliasKey = registerToken(alias, 1_000_000 + planIndex * 1000 + aliasIndex + 1);
            if (!aliasKey || aliasKey === nameKey)
                return;
            declarations.push({
                name, nameKey, alias: displayOf(aliasKey), aliasKey, origin: 'author-plan',
            });
        });
    });
    const items = [];
    let sequence = 0;
    for (const row of rows) {
        const list = Array.isArray(row.record.characters) ? row.record.characters : [];
        for (const rawItem of list) {
            const parsed = typeof rawItem === 'string' ? parseLegacyCharacterString(rawItem) : rawItem;
            if (!isObject(parsed))
                continue;
            const name = displayToken(parsed.name);
            const nameKey = tokenKey(name);
            if (!name || !nameKey) {
                warnings.push(`章节 ${row.chapterId || row.order} 有一条人物记忆缺少姓名，已跳过。`);
                continue;
            }
            sequence += 1;
            registerToken(name, sequence * 100);
            const aliases = [];
            asTokenList(parsed.aliases ?? parsed.alias).forEach((alias, aliasIndex) => {
                const aliasKey = registerToken(alias, sequence * 100 + aliasIndex + 1);
                if (!aliasKey || aliasKey === nameKey)
                    return;
                aliases.push({ display: displayOf(aliasKey), key: aliasKey });
                declarations.push({ name, nameKey, alias: displayOf(aliasKey), aliasKey, origin: 'record' });
            });
            items.push({ row, item: parsed, seq: sequence, name, nameKey, aliases });
        }
    }
    // Union-find over explicit name/alias links. Conflicting links are tracked
    // separately and never unioned, so an ambiguous token stays pending.
    const parent = new Map();
    function ensure(key) {
        if (!parent.has(key))
            parent.set(key, key);
    }
    function find(key) {
        ensure(key);
        let root = key;
        while (parent.get(root) !== root)
            root = parent.get(root);
        let cursor = key;
        while (parent.get(cursor) !== cursor) {
            const next = parent.get(cursor);
            parent.set(cursor, root);
            cursor = next;
        }
        return root;
    }
    function union(left, right) {
        ensure(left);
        ensure(right);
        const leftRoot = find(left);
        const rightRoot = find(right);
        if (leftRoot !== rightRoot)
            parent.set(rightRoot, leftRoot);
    }
    const contested = new Set(planDuplicateNames);
    const contests = new Map();
    const aliasDeclarers = new Map();
    function addContest(aliasKey, declarerKey, planAnchor = false) {
        let info = contests.get(aliasKey);
        if (!info) {
            info = { declarers: new Set(), planAnchor: false };
            contests.set(aliasKey, info);
        }
        if (declarerKey)
            info.declarers.add(declarerKey);
        if (planAnchor || planNameIndex.has(aliasKey))
            info.planAnchor = true;
    }
    function addAliasDeclarer(aliasKey, declarerKey) {
        let set = aliasDeclarers.get(aliasKey);
        if (!set) {
            set = new Set();
            aliasDeclarers.set(aliasKey, set);
        }
        set.add(declarerKey);
    }
    for (const key of planDuplicateNames)
        addContest(key, undefined, true);
    for (const key of tokens.keys())
        ensure(key);
    // Plan declarations come first so an explicitly planned alias chain is
    // established before record declarations are checked against it.
    const orderedDeclarations = [
        ...declarations.filter(item => item.origin === 'author-plan'),
        ...declarations.filter(item => item.origin === 'record'),
    ];
    for (const declaration of orderedDeclarations) {
        const { nameKey, aliasKey } = declaration;
        if (nameKey === aliasKey)
            continue;
        if (contested.has(nameKey)) {
            addContest(aliasKey, nameKey);
            contested.add(aliasKey);
            addAliasDeclarer(aliasKey, nameKey);
            continue;
        }
        if (contested.has(aliasKey)) {
            addContest(aliasKey, nameKey);
            addAliasDeclarer(aliasKey, nameKey);
            continue;
        }
        const priorDeclarers = [...(aliasDeclarers.get(aliasKey) || [])];
        let conflict = false;
        for (const other of priorDeclarers) {
            if (find(other) !== find(nameKey)) {
                conflict = true;
                break;
            }
        }
        if (!conflict && planNameIndex.has(aliasKey) && find(aliasKey) !== find(nameKey)) {
            conflict = true;
        }
        addAliasDeclarer(aliasKey, nameKey);
        if (conflict) {
            contested.add(aliasKey);
            addContest(aliasKey, nameKey);
            for (const other of priorDeclarers)
                addContest(aliasKey, other);
            continue;
        }
        union(nameKey, aliasKey);
    }
    // If a token is ambiguous, aliases declared by it are ambiguous as well.
    let tainted = true;
    while (tainted) {
        tainted = false;
        for (const [aliasKey, declarers] of aliasDeclarers) {
            for (const declarer of declarers) {
                if (declarer === aliasKey || !contested.has(declarer))
                    continue;
                addContest(aliasKey, declarer);
                if (!contested.has(aliasKey)) {
                    contested.add(aliasKey);
                    tainted = true;
                }
            }
        }
    }
    const groupTokens = new Map();
    for (const key of tokens.keys()) {
        const root = find(key);
        let set = groupTokens.get(root);
        if (!set) {
            set = new Set();
            groupTokens.set(root, set);
        }
        set.add(key);
    }
    function pickCanonical(tokensInGroup) {
        const nonContested = [...tokensInGroup].filter(key => !contested.has(key));
        const pool = nonContested.length > 0 ? nonContested : [...tokensInGroup];
        const planPool = pool
            .filter(key => planNameIndex.has(key))
            .sort((left, right) => planNameIndex.get(left) - planNameIndex.get(right));
        if (planPool.length > 0)
            return planPool[0];
        const roots = pool.filter(key => {
            const declarers = aliasDeclarers.get(key);
            if (!declarers || declarers.size === 0)
                return true;
            return [...declarers].every(declarer => declarer === key || !tokensInGroup.has(declarer));
        });
        const preferred = roots.length > 0 ? roots : pool;
        preferred.sort((left, right) => rankOf(left) - rankOf(right) || displayOf(left).localeCompare(displayOf(right)));
        return preferred[0];
    }
    const canonicalByGroup = new Map();
    for (const [root, tokensInGroup] of groupTokens) {
        canonicalByGroup.set(root, pickCanonical(tokensInGroup));
    }
    function canonicalNameForToken(key) {
        return displayOf(canonicalByGroup.get(find(key)) || key);
    }
    const candidateCache = new Map();
    function candidatesFor(key, seen = new Set()) {
        const cached = candidateCache.get(key);
        if (cached)
            return cached;
        if (seen.has(key))
            return [];
        seen.add(key);
        const names = [];
        const info = contests.get(key);
        const declarers = new Set(info?.declarers || []);
        for (const declarer of aliasDeclarers.get(key) || [])
            declarers.add(declarer);
        for (const declarer of declarers) {
            if (declarer === key)
                continue;
            if (contested.has(declarer)) {
                for (const name of candidatesFor(declarer, new Set(seen)))
                    names.push(name);
            }
            else {
                names.push(canonicalNameForToken(declarer));
            }
        }
        if (planNameIndex.has(key) || info?.planAnchor)
            names.push(displayOf(key));
        const unique = uniqueTexts(names);
        if (unique.length === 0)
            unique.push(displayOf(key));
        candidateCache.set(key, unique);
        return unique;
    }
    function placeholderAliases(key) {
        const out = [];
        for (const [aliasKey, declarers] of aliasDeclarers) {
            if (aliasKey === key || !declarers.has(key))
                continue;
            const display = displayOf(aliasKey);
            if (!out.includes(display))
                out.push(display);
        }
        return out.sort((left, right) => rankOf(tokenKey(left)) - rankOf(tokenKey(right)) || left.localeCompare(right));
    }
    const accs = new Map();
    function createAcc(key, name, tokenKeyValue, root, placeholder, candidates, seq) {
        return {
            key,
            name,
            tokenKey: tokenKeyValue,
            root,
            placeholder,
            candidateNames: candidates,
            fields: emptyFields(),
            knowledgeItems: [],
            changes: [],
            provenance: [],
            knowledgeClear: null,
            firstSeq: seq,
            firstSeen: null,
            lastSeen: null,
            needsVerification: false,
            verificationReasons: [],
            involvements: [],
        };
    }
    function accForItem(info) {
        const { nameKey, row } = info;
        if (contested.has(nameKey)) {
            const key = `amb:${nameKey}`;
            let acc = accs.get(key);
            if (!acc) {
                acc = createAcc(key, displayOf(nameKey), nameKey, '', true, candidatesFor(nameKey), info.seq);
                accs.set(key, acc);
            }
            return acc;
        }
        const root = find(nameKey);
        const key = `grp:${root}`;
        let acc = accs.get(key);
        if (!acc) {
            const canonicalKey = canonicalByGroup.get(root) || nameKey;
            acc = createAcc(key, displayOf(canonicalKey), canonicalKey, root, false, [], info.seq);
            accs.set(key, acc);
        }
        return acc;
    }
    function canonicalizePerson(token) {
        const key = tokenKey(token);
        if (!key || contested.has(key))
            return token;
        if (!tokens.has(key))
            return token;
        return canonicalNameForToken(key);
    }
    function markVerification(acc, reason) {
        acc.needsVerification = true;
        if (reason && !acc.verificationReasons.includes(reason))
            acc.verificationReasons.push(reason);
    }
    function updateScalar(acc, field, status, value, source) {
        const previous = acc.fields[field];
        acc.fields[field] = { status, value: status === 'recorded' ? value : null, source };
        acc.changes.push({
            chapterId: source.chapterId,
            order: source.order,
            versionId: source.versionId,
            title: source.title,
            field,
            kind: 'field',
            status,
            value: status === 'recorded' ? value : null,
            previous: previous.status === 'recorded' ? previous.value : (previous.status === 'cleared' ? null : undefined),
            source,
        });
        acc.provenance.push({
            ...source,
            kind: 'field',
            field,
            status,
            ...(status === 'recorded' ? { value } : {}),
        });
    }
    function deactivateKnowledge(acc, target, status, source, byId, event) {
        if (!target.active)
            return;
        target.active = false;
        target.effective = false;
        target.status = status;
        if (status === 'corrected')
            target.correctedBy = byId;
        else if (status === 'superseded')
            target.supersededBy = byId;
        else
            target.retractedBy = byId;
        target.statusSource = source;
        acc.changes.push({
            chapterId: source.chapterId,
            order: source.order,
            versionId: source.versionId,
            title: source.title,
            field: 'knowledge',
            kind: 'knowledge',
            event,
            status,
            factId: target.factId || '',
            mode: target.mode,
            value: target.fact,
            itemId: target.id,
            byId,
            source,
        });
    }
    function clearAllKnowledge(acc, source) {
        for (const entry of acc.knowledgeItems) {
            if (entry.active)
                deactivateKnowledge(acc, entry, 'cleared', source, '', 'cleared');
        }
        acc.knowledgeClear = source;
        acc.changes.push({
            chapterId: source.chapterId,
            order: source.order,
            versionId: source.versionId,
            title: source.title,
            field: 'knowledge',
            kind: 'knowledge',
            event: 'cleared',
            status: 'cleared',
            value: null,
            source,
        });
        acc.provenance.push({ ...source, kind: 'field', field: 'knowledge', status: 'cleared' });
    }
    let itemSeq = 0;
    for (const info of items) {
        const { row, item, nameKey } = info;
        itemSeq += 1;
        const acc = accForItem(info);
        const source = makeSource(row, item);
        const appearance = {
            chapterId: row.chapterId,
            order: row.order,
            versionId: row.versionId,
            title: row.title,
            ...(source.quote ? { quote: source.quote } : {}),
            verified: source.verified === true,
        };
        if (!acc.firstSeen)
            acc.firstSeen = appearance;
        acc.lastSeen = appearance;
        acc.fields.recentAppearance = { status: 'recorded', value: appearance, source };
        acc.provenance.push({ ...source, kind: 'appearance', field: 'recentAppearance', status: 'recorded' });
        if (row.needsVerification)
            markVerification(acc, row.verificationReason || '记录待核');
        if (row.duplicateChapter)
            markVerification(acc, `章节 ${row.chapterId} 有多条记忆记录`);
        const clearSet = new Set();
        for (const key of ['clearedFields', 'clears', 'clear', 'cleared']) {
            if (item[key] === undefined)
                continue;
            const entries = Array.isArray(item[key]) ? item[key] : (typeof item[key] === 'string' ? item[key].split(/[，,、;；\s]+/) : []);
            for (const entry of entries) {
                if (typeof entry !== 'string')
                    continue;
                const field = entry.trim();
                if (isTrackedField(field))
                    clearSet.add(field);
            }
        }
        const recorded = new Map();
        if (isObject(item.fields)) {
            for (const field of SCALAR_FIELDS) {
                const entry = item.fields[field];
                if (isObject(entry)) {
                    const status = asText(entry.status, 20).toLowerCase();
                    if (status === 'cleared')
                        clearSet.add(field);
                    else {
                        const value = asText(entry.value, 4000);
                        if (value)
                            recorded.set(field, value);
                    }
                }
                else {
                    const value = asText(entry, 4000);
                    if (value)
                        recorded.set(field, value);
                }
            }
            if (isObject(item.fields.knowledge) && asText(item.fields.knowledge.status, 20).toLowerCase() === 'cleared') {
                clearSet.add('knowledge');
            }
        }
        for (const field of SCALAR_FIELDS) {
            const value = asText(item[field], 4000);
            if (value)
                recorded.set(field, value);
        }
        for (const field of SCALAR_FIELDS) {
            if (recorded.has(field)) {
                clearSet.delete(field);
                updateScalar(acc, field, 'recorded', recorded.get(field), source);
            }
            else if (clearSet.has(field)) {
                updateScalar(acc, field, 'cleared', null, source);
            }
        }
        if (clearSet.has('knowledge'))
            clearAllKnowledge(acc, source);
        const rawKnowledgeList = Array.isArray(item.knowledgeItems) ? item.knowledgeItems : [];
        const hasStructured = rawKnowledgeList.length > 0;
        const knowledgeEntries = [];
        if (hasStructured) {
            for (const raw of rawKnowledgeList) {
                if (typeof raw === 'string')
                    knowledgeEntries.push({ fact: raw });
                else if (isObject(raw))
                    knowledgeEntries.push(raw);
            }
        }
        else {
            const legacyText = asText(item.knowledge, 2000);
            if (legacyText)
                knowledgeEntries.push({ fact: legacyText, mode: 'known', via: 'other', legacy: true });
        }
        knowledgeEntries.forEach((raw, index) => {
            const fact = asText(raw.fact ?? raw.text, 1000);
            if (!fact) {
                warnings.push(`人物「${acc.name}」在 ${row.chapterId || row.order} 有一条知识项缺少事实内容，已跳过。`);
                return;
            }
            const factId = asText(raw.factId, 120);
            let mode = asText(raw.mode, 20).toLowerCase() || 'known';
            if (!KNOWLEDGE_MODES.has(mode)) {
                warnings.push(`人物「${acc.name}」的知识项 mode「${mode}」无效，已按 known 处理。`);
                mode = 'known';
            }
            let via = asText(raw.via, 20).toLowerCase() || 'other';
            if (!KNOWLEDGE_VIAS.has(via)) {
                warnings.push(`人物「${acc.name}」的知识项 via「${via}」无效，已按 other 处理。`);
                via = 'other';
            }
            const rawStatus = asText(raw.status, 30).toLowerCase() || 'active';
            const activeFlag = raw.active !== false && !raw.associationPending && !INACTIVE_STATUSES.has(rawStatus);
            const corrects = asReferenceList(raw.corrects);
            const hiddenFrom = asTokenList(raw.hiddenFrom ?? raw.hideFrom).map(canonicalizePerson);
            const sourceK = makeKnowledgeSource(row, item, raw);
            const legacy = raw.legacy === true || (!hasStructured && knowledgeEntries.length === 1);
            const quote = asText(sourceK.quote ?? raw.quote, 400);
            let id = asText(raw.id, 120);
            if (!id)
                id = `k_${row.chapterId || row.order}_${itemSeq}_${index + 1}`;
            let baseId = id;
            let suffix = 2;
            while (acc.knowledgeItems.some(entry => entry.id === id)) {
                id = `${baseId}_${suffix}`;
                suffix += 1;
            }
            const entry = {
                id,
                factId,
                fact,
                mode,
                via,
                status: activeFlag ? 'active' : raw.associationPending ? 'inactive' : rawStatus,
                active: activeFlag,
                effective: activeFlag,
                chapterId: row.chapterId,
                order: row.order,
                versionId: row.versionId,
                title: row.title,
                source: sourceK,
                quote,
                hiddenFrom,
                corrects,
                legacy,
                origin: sourceK.origin,
            };
            if (raw.associationPending) {
                entry.associationPending = asText(raw.associationPending, 300);
                markVerification(acc, entry.associationPending);
            }
            if (raw.status && raw.status !== 'active')
                entry.inputStatus = rawStatus;
            const unresolved = [];
            const alreadyCorrected = new Set();
            for (const ref of corrects) {
                const targets = acc.knowledgeItems.filter(prev => prev.id === ref || (prev.factId && prev.factId === ref));
                if (targets.length === 0) {
                    unresolved.push(ref);
                    continue;
                }
                for (const target of targets) {
                    if (!target.active)
                        continue;
                    alreadyCorrected.add(target.id);
                    deactivateKnowledge(acc, target, 'corrected', sourceK, id, 'corrected');
                }
            }
            if (unresolved.length > 0) {
                entry.unresolvedCorrects = unresolved;
                markVerification(acc, '认知更正缺少该人物的有效原记录，关联待核');
                warnings.push(`人物「${acc.name}」的知识更正引用了未找到的 factId/条目：${unresolved.join('、')}。`);
            }
            if (activeFlag && factId) {
                for (const target of acc.knowledgeItems) {
                    if (!target.active || target.factId !== factId || alreadyCorrected.has(target.id))
                        continue;
                    const status = target.mode === 'misbelief' && mode === 'known' ? 'corrected' : 'superseded';
                    deactivateKnowledge(acc, target, status, sourceK, id, status);
                }
            }
            else if (!activeFlag && factId && RETRACT_STATUSES.has(rawStatus)) {
                for (const target of acc.knowledgeItems) {
                    if (!target.active || target.factId !== factId || alreadyCorrected.has(target.id))
                        continue;
                    deactivateKnowledge(acc, target, rawStatus, sourceK, id, rawStatus);
                }
                acc.knowledgeClear = sourceK;
            }
            acc.knowledgeItems.push(entry);
            acc.changes.push({
                chapterId: sourceK.chapterId,
                order: sourceK.order,
                versionId: sourceK.versionId,
                title: sourceK.title,
                field: 'knowledge',
                kind: 'knowledge',
                event: activeFlag ? 'added' : rawStatus,
                status: activeFlag ? 'recorded' : rawStatus,
                factId,
                mode,
                via,
                value: fact,
                itemId: id,
                source: sourceK,
            });
            acc.provenance.push({
                ...sourceK,
                kind: 'knowledge',
                field: 'knowledge',
                status: entry.active ? 'recorded' : entry.status,
                factId,
                mode,
                value: fact,
                itemId: id,
            });
            if (entry.active && mode === 'secret') {
                // hiddenFrom is already stored on the active item; no extra side channel.
            }
        });
    }
    // Collect ambiguous tokens in first-seen order and mark involved characters.
    const orderedContested = [...contested].sort((left, right) => rankOf(left) - rankOf(right) || displayOf(left).localeCompare(displayOf(right)));
    const ambiguities = [];
    const ambiguityByToken = new Map();
    for (const key of orderedContested) {
        const candidateNames = candidatesFor(key);
        const kind = planDuplicateNames.has(key) ? 'name' : 'alias';
        const display = displayOf(key);
        const record = {
            kind,
            token: display,
            candidateNames,
            candidates: candidateNames,
            message: kind === 'name'
                ? `人物名「${display}」存在同名/定义冲突，可能指向 ${candidateNames.join('、')}，待作者确认，未自动归并。`
                : `别名「${display}」可能指向 ${candidateNames.join('、')}，待作者确认，未自动归并。`,
        };
        ambiguities.push(record);
        ambiguityByToken.set(key, record);
        if (kind === 'name')
            warnings.push(record.message);
        else
            warnings.push(record.message);
    }
    const rawCharacters = [];
    const accList = [...accs.values()].sort((left, right) => left.firstSeq - right.firstSeq || left.name.localeCompare(right.name));
    for (const acc of accList) {
        for (const [key, ambiguity] of ambiguityByToken) {
            if (acc.placeholder)
                continue;
            if (!ambiguity.candidateNames.includes(acc.name))
                continue;
            acc.involvements.push({ tokenKey: key, candidates: ambiguity.candidateNames });
        }
        const activeItems = acc.knowledgeItems.filter(entry => entry.active === true);
        const knownFacts = activeItems.filter(entry => entry.mode === 'known');
        const activeBeliefs = activeItems.filter(entry => entry.mode === 'misbelief' || entry.mode === 'suspect');
        const secrets = activeItems.filter(entry => entry.mode === 'secret');
        if (activeItems.length > 0) {
            const latest = activeItems[activeItems.length - 1];
            acc.fields.knowledge = {
                status: 'recorded',
                value: activeItems.map(entry => entry.fact).join('；'),
                source: latest.source || null,
            };
        }
        else if (acc.knowledgeClear) {
            acc.fields.knowledge = { status: 'cleared', value: null, source: acc.knowledgeClear };
        }
        else {
            acc.fields.knowledge = { status: 'unrecorded', value: null, source: null };
        }
        let aliases;
        if (acc.placeholder) {
            aliases = placeholderAliases(acc.tokenKey);
        }
        else {
            const tokensInGroup = groupTokens.get(acc.root) || new Set();
            aliases = [...tokensInGroup]
                .filter(key => key !== acc.tokenKey && !contested.has(key))
                .map(displayOf)
                .filter((alias, index, list) => Boolean(alias) && list.indexOf(alias) === index)
                .sort((left, right) => rankOf(tokenKey(left)) - rankOf(tokenKey(right)) || left.localeCompare(right));
        }
        const involvedCandidates = uniqueTexts(acc.involvements.flatMap(item => item.candidates));
        const ambiguousAliases = acc.placeholder
            ? []
            : uniqueTexts(acc.involvements.map(item => displayOf(item.tokenKey)));
        const ambiguous = acc.placeholder || acc.involvements.length > 0;
        const candidateNames = acc.placeholder
            ? acc.candidateNames
            : (ambiguous ? involvedCandidates : []);
        const clearedFields = TRACKED_FIELDS.filter(field => acc.fields[field].status === 'cleared');
        const unrecordedFields = TRACKED_FIELDS.filter(field => acc.fields[field].status === 'unrecorded');
        const valueOf = (field) => (acc.fields[field].status === 'recorded' ? acc.fields[field].value : '');
        const recentAppearance = acc.lastSeen;
        rawCharacters.push({
            name: acc.name,
            aliases,
            ambiguous,
            candidateNames,
            ambiguousAliases,
            placeholder: acc.placeholder,
            chapterId: recentAppearance?.chapterId || '',
            order: recentAppearance?.order ?? 0,
            versionId: recentAppearance?.versionId || '',
            title: recentAppearance?.title || '',
            fields: acc.fields,
            state: valueOf('state'),
            location: valueOf('location'),
            emotion: valueOf('emotion'),
            goal: valueOf('goal'),
            relationships: valueOf('relationships'),
            knowledge: valueOf('knowledge') || '',
            recentAppearance,
            lastSeen: recentAppearance,
            firstSeen: acc.firstSeen,
            knowledgeItems: acc.knowledgeItems,
            activeBeliefs,
            knownFacts,
            secrets,
            clearedFields,
            unrecordedFields,
            changes: acc.changes,
            provenance: acc.provenance,
            needsVerification: acc.needsVerification,
            verificationReasons: acc.verificationReasons,
        });
    }
    // byName maps explicit names and unambiguous aliases to their snapshot.
    // Ambiguous tokens map to the pending placeholder (never to a guessed name).
    const byName = {};
    const characterByAccKey = new Map();
    accList.forEach((acc, index) => characterByAccKey.set(acc.key, rawCharacters[index]));
    function mapName(token, character) {
        const display = displayToken(token);
        if (!display)
            return;
        for (const key of [display, display.toLowerCase()]) {
            if (!key)
                continue;
            if (Object.prototype.hasOwnProperty.call(byName, key))
                continue;
            Object.defineProperty(byName, key, {
                value: character, enumerable: true, configurable: true, writable: true,
            });
        }
    }
    for (const acc of accList) {
        const character = characterByAccKey.get(acc.key);
        if (acc.placeholder) {
            mapName(acc.name, character);
            for (const alias of character.aliases)
                mapName(alias, character);
            continue;
        }
        const tokensInGroup = groupTokens.get(acc.root) || new Set();
        for (const key of tokensInGroup) {
            if (contested.has(key))
                continue;
            mapName(displayOf(key), character);
        }
        mapName(acc.name, character);
        for (const alias of character.aliases)
            mapName(alias, character);
    }
    Object.defineProperty(byName, 'get', {
        enumerable: false,
        configurable: true,
        value: (name) => {
            for (const key of [displayToken(name), displayToken(name).toLowerCase()]) {
                if (key && Object.prototype.hasOwnProperty.call(byName, key))
                    return byName[key];
            }
            return undefined;
        },
    });
    const readerKnown = collectSection(rows, 'reveals');
    const objectiveFacts = collectSection(rows, 'worldFacts');
    // Candidate names/aliases/factIds a memory extraction model may reuse.
    const candidateCharacters = [];
    const candidateByName = new Map();
    function addCandidateCharacter(name, aliases, source) {
        const display = displayToken(name);
        if (!display)
            return;
        const cleanAliases = aliases
            .map(displayToken)
            .filter(alias => alias && tokenKey(alias) !== tokenKey(display) && !contested.has(tokenKey(alias)));
        let existing = candidateByName.get(display);
        if (!existing) {
            existing = { name: display, aliases: [], source };
            candidateByName.set(display, existing);
            candidateCharacters.push(existing);
        }
        for (const alias of cleanAliases) {
            if (!existing.aliases.includes(alias))
                existing.aliases.push(alias);
        }
    }
    for (const plan of planCharacters) {
        const nameKey = tokenKey(plan.name);
        if (planDuplicateNames.has(nameKey) || contested.has(nameKey))
            continue;
        const aliases = asTokenList(plan.aliases ?? plan.alias).filter(alias => !contested.has(tokenKey(alias)));
        addCandidateCharacter(plan.name, aliases, 'author-plan');
    }
    for (const character of rawCharacters) {
        if (character.placeholder)
            continue;
        addCandidateCharacter(character.name, character.aliases, 'memory');
    }
    const candidateAliases = [];
    for (const character of candidateCharacters) {
        for (const alias of character.aliases) {
            if (!candidateAliases.some(item => item.alias === alias && item.name === character.name)) {
                candidateAliases.push({ alias, name: character.name });
            }
        }
    }
    const rawFacts = [];
    let factSeq = 0;
    for (const character of rawCharacters) {
        if (character.placeholder || character.ambiguous)
            continue;
        for (const entry of character.knowledgeItems) {
            if (!entry.factId || entry.associationPending)
                continue;
            rawFacts.push({
                factId: entry.factId,
                fact: entry.fact,
                mode: entry.mode,
                chapterId: entry.chapterId || '',
                order: Number(entry.order) || 0,
                character: character.name,
                itemId: entry.id,
                active: entry.active === true,
                hiddenFrom: entry.hiddenFrom,
                seq: factSeq++,
            });
        }
    }
    for (const [mode, entries] of [['objective', objectiveFacts], ['reader', readerKnown]]) {
        for (const entry of entries) {
            if (!entry.factId)
                continue;
            rawFacts.push({
                factId: entry.factId, fact: entry.text, mode, chapterId: entry.chapterId, order: entry.order,
                character: '', seq: factSeq++,
            });
        }
    }
    rawFacts.sort((left, right) => left.order - right.order || left.seq - right.seq);
    const facts = [];
    const factIndex = new Map();
    for (const raw of rawFacts) {
        let fact = factIndex.get(raw.factId);
        if (!fact) {
            fact = {
                factId: raw.factId,
                fact: raw.fact,
                mode: raw.mode,
                modes: [],
                characters: [],
                chapterIds: [],
                order: raw.order,
                firstChapterId: raw.chapterId || '',
                lastChapterId: raw.chapterId || '',
                latestOrder: raw.order,
                claims: [],
            };
            factIndex.set(raw.factId, fact);
            facts.push(fact);
        }
        if (raw.fact)
            fact.fact = raw.fact;
        fact.mode = raw.mode;
        if (raw.mode && !fact.modes.includes(raw.mode))
            fact.modes.push(raw.mode);
        if (raw.character && !fact.characters.includes(raw.character))
            fact.characters.push(raw.character);
        if (raw.chapterId && !fact.chapterIds.includes(raw.chapterId))
            fact.chapterIds.push(raw.chapterId);
        if (raw.chapterId)
            fact.lastChapterId = raw.chapterId;
        if (raw.order && (!fact.order || raw.order < fact.order))
            fact.order = raw.order;
        fact.latestOrder = raw.order;
        fact.claims.push(raw);
    }
    const candidates = {
        characters: candidateCharacters,
        aliases: candidateAliases,
        factIds: facts.map(item => item.factId),
        facts,
    };
    return {
        characters: rawCharacters,
        byName,
        ambiguities,
        readerKnown,
        objectiveFacts,
        candidates,
        warnings: uniqueTexts(warnings),
    };
}
/**
 * Known names/aliases and factIds available before the target chapter. Memory
 * extraction can only reuse one of these factIds (or omit factId) and must not
 * invent a new id and silently expect it to match an older fact.
 */
export function characterFactCandidates(records, options = {}) {
    const ledger = reconcileCharacters(records, options);
    const candidates = ledger.candidates;
    return { ...candidates, candidates };
}
