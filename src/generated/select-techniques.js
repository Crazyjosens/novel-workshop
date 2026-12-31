/**
 * Pure technique selection for Novel Workshop.
 *
 * This module has no host or storage dependencies. It takes a scene, the
 * unified candidates produced by the JS services, and per-request author
 * choices; it returns the selected items plus an auditable decision log.
 */
const DEFAULT_MAX_AUTOMATIC = 6;
const MAX_ARCHIVE_CANDIDATES = 40;
const GENERIC_STOP_WORDS = new Set([
    '适用', '适用于', '适合', '适合用于', '用于', '可用于', '使用', '场景', '情况', '情况下', '时候',
    '本章', '本场', '本次', '当前', '作者', '要求', '经验', '反馈', '写作', '参考', '这种', '这个',
    '这些', '其他', '一般', '通常', '尽量', '可以', '需要', '不要', '避免', '优先', '为主', '以及',
    '或者', '并且', '而且', '如果', '若是', '因为', '所以', '但是', '不过', '仍然', '其中', '为了',
    '通过', '进行', '不适用', '不适合', '不适用于', '不适合用于', '不要用于', '不要使用', '避免使用',
    '不用于', '仅作参考', '仅供参考', '不必全用', '以本次要求为准', '以本次作者要求为准',
    '若本次作者要求不同', '本次作者要求不同', '仅来自本次作品', '反馈的经验', '视情况使用',
    '不强制使用', 'the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'when', 'where',
    'use', 'used', 'using', 'write', 'writing', 'scene', 'chapter', 'avoid', 'except', 'if', 'not',
    'of', 'in', 'on', 'to', 'a', 'an',
]);
const FUNCTION_CHARS = /^[的了着和与及或是在有为对把被将就都也都而但并且以着吗呢吧啊很更最不没用我你他她它们这那些个之其于]$/;
const DISCLAIMER_PATTERNS = [
    /以.*本次.*(?:作者.*)?要求为准/,
    /作者(?:本次)?(?:明确)?要求(?:不同|优先|为准)/,
    /本次作者要求不同/,
    /不必全用/,
    /仅作参考|仅供参考/,
    /^仅来自/,
    /^反馈的经验$/,
    /视情况.*使用/,
    /不强制使用/,
];
function asText(value) {
    return typeof value === 'string' ? value.trim() : '';
}
function normalizeForMatch(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}
function uniqueStrings(values) {
    const out = [];
    const seen = new Set();
    for (const value of values) {
        const text = asText(value);
        if (!text || seen.has(text))
            continue;
        seen.add(text);
        out.push(text);
    }
    return out;
}
function asStringList(value) {
    if (Array.isArray(value)) {
        return uniqueStrings(value.filter((item) => typeof item === 'string'));
    }
    if (typeof value === 'string') {
        const text = value.trim();
        return text ? [text] : [];
    }
    return [];
}
function normalizeGenres(value) {
    let list = [];
    if (Array.isArray(value))
        list = value;
    else if (typeof value === 'string')
        list = value.split(/[，,、;；/|]+/);
    else
        return [];
    const out = [];
    const seen = new Set();
    for (const raw of list) {
        if (typeof raw !== 'string')
            continue;
        const text = raw.replace(/\s+/g, ' ').trim();
        if (!text)
            continue;
        const key = normalizeForMatch(text);
        if (!key || seen.has(key))
            continue;
        seen.add(key);
        out.push(text);
        if (out.length >= 24)
            break;
    }
    return out;
}
function defaultSourceLabel(source) {
    if (source === 'archive')
        return '原书参考';
    if (source === 'feedback')
        return '作者改稿经验';
    return '学徒知识';
}
function roundScore(value) {
    return Math.round(value * 1000) / 1000;
}
function makeIdSet(value) {
    const values = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    const out = new Set();
    for (const item of values) {
        if (typeof item !== 'string')
            continue;
        const text = item.trim();
        if (text)
            out.add(text);
    }
    return out;
}
function idMatches(set, candidate) {
    return set.has(candidate.id) || set.has(`${candidate.source || 'knowledge'}:${candidate.id}`);
}
function normalizeCandidate(raw, sceneWorkId) {
    const source = raw.source === 'archive' || raw.source === 'feedback' ? raw.source : 'knowledge';
    const sourceLabel = asText(raw.sourceLabel) || defaultSourceLabel(source);
    const workId = asText(raw.workId);
    const scope = raw.scope === 'work' || raw.scope === 'general' || raw.scope === 'archive'
        ? raw.scope
        : (source === 'archive' ? 'archive' : (workId ? 'work' : 'general'));
    const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : undefined;
    let status = typeof raw.status === 'string' ? raw.status.trim() : '';
    if (!status)
        status = enabled === false ? 'disabled' : 'active';
    const autoEligible = typeof raw.autoEligible === 'boolean' ? raw.autoEligible : undefined;
    const rawScore = Number(raw.score);
    return {
        ...raw,
        id: asText(raw.id),
        source,
        sourceLabel,
        origin: asText(raw.origin),
        actor: asText(raw.actor),
        name: asText(raw.name),
        dimension: asText(raw.dimension),
        practice: asText(raw.practice),
        whenToUse: asText(raw.whenToUse),
        exceptions: asText(raw.exceptions),
        effect: asText(raw.effect),
        scope,
        workId,
        workTitle: asText(raw.workTitle),
        status,
        ...(enabled !== undefined ? { enabled } : {}),
        genres: normalizeGenres(raw.genres),
        conflictGroup: asText(raw.conflictGroup),
        feedbackId: asText(raw.feedbackId),
        feedbackIds: asStringList(raw.feedbackIds),
        evidenceLinks: Array.isArray(raw.evidenceLinks) ? raw.evidenceLinks.slice(0, 100) : [],
        evidenceWarning: asText(raw.evidenceWarning),
        ...(autoEligible !== undefined ? { autoEligible } : {}),
        autoBlockedReason: asText(raw.autoBlockedReason),
        evidence: raw.evidence === undefined ? [] : raw.evidence,
        sourceRef: raw.sourceRef && typeof raw.sourceRef === 'object' ? raw.sourceRef : null,
        ...(Number.isFinite(rawScore) ? { score: rawScore } : {}),
        matchPaths: asStringList(raw.matchPaths),
    };
}
function normalizeScene(raw) {
    const scene = raw && typeof raw === 'object' ? raw : {};
    const genres = normalizeGenres(scene.genres).slice(0, 12);
    const fields = [
        { key: 'title', label: '章节标题', text: normalizeForMatch(scene.title) },
        { key: 'goal', label: '章节目标', text: normalizeForMatch(scene.goal) },
        { key: 'instruction', label: '本次要求', text: normalizeForMatch(scene.instruction) },
        { key: 'focusText', label: '当前场景/章纲', text: normalizeForMatch(scene.focusText) },
    ].filter(field => field.text.length > 0);
    return {
        workId: asText(scene.workId),
        chapterId: asText(scene.chapterId),
        genres,
        fields,
    };
}
function splitClauses(value) {
    return normalizeForMatch(value)
        .split(/[，,。；;：:、！!？?\n\r\t（）()\[\]【】《》<>“”"'/]+|(?:以及|或者|并且|而且)/)
        .map(item => item.trim())
        .filter(Boolean);
}
function isDisclaimerClause(clause) {
    const compact = clause.replace(/\s+/g, '');
    if (!compact)
        return true;
    return DISCLAIMER_PATTERNS.some(pattern => pattern.test(compact));
}
function stripPositiveLead(clause) {
    return clause
        .replace(/^(?:(?:适用场景|适用条件|适用对象|适用|适用于|适合用于|适合|用于写|可用于写|可用于|用于|写|在)\s*)+/, '')
        .replace(/(?:的场景|的情况|的时候|情况下|场景|情况|时候)$/, '')
        .trim();
}
function stripExceptionLead(clause) {
    return clause
        .replace(/^(?:(?:但是|但|不过|然而|另外|注意|例外|排除|如果|若是|若|当|除非|则)\s*)+/, '')
        .replace(/^(?:(?:不适用于|不适合用于|不适合|不能用于|不要用于|避免用于|不用于|不要使用|避免使用|不适用|不要|别)\s*)+/, '')
        .replace(/^(?:(?:写|在)\s*)+/, '')
        .replace(/(?:的时候|时)?(?:不适用|不适合|不要用|不用|不合适)$/, '')
        .replace(/(?:的场景|的情况|的时候|情况下|场景|情况|时候)$/, '')
        .trim();
}
function isUsefulFragment(fragment) {
    const compact = fragment.replace(/\s+/g, '');
    if (compact.length < 2)
        return false;
    if (GENERIC_STOP_WORDS.has(fragment) || GENERIC_STOP_WORDS.has(compact))
        return false;
    if (!/[a-z0-9\u3400-\u9fff]/i.test(compact))
        return false;
    if ([...compact].every(char => FUNCTION_CHARS.test(char)))
        return false;
    return true;
}
function hasAsciiBoundaryIssue(source, start, end) {
    const isAlnum = (position) => position >= 0 && position < source.length && /[a-z0-9]/.test(source.charAt(position));
    return (isAlnum(start) && isAlnum(start - 1)) || (isAlnum(end - 1) && isAlnum(end));
}
/**
 * Literal matching only: take the longest non-overlapping substrings of one
 * clause that occur verbatim in the scene fields. No semantic/negation model.
 */
function findClauseMatches(clause, sceneFields, maxLength = 24) {
    const hits = [];
    if (!clause)
        return hits;
    const chosen = [];
    const upper = Math.min(maxLength, clause.length);
    for (let length = upper; length >= 2; length -= 1) {
        for (let start = 0; start + length <= clause.length; start += 1) {
            const end = start + length;
            if (clause[start] === ' ' || clause[end - 1] === ' ')
                continue;
            if (chosen.some(range => start < range.end && end > range.start))
                continue;
            const fragment = clause.slice(start, end);
            if (!isUsefulFragment(fragment) || hasAsciiBoundaryIssue(clause, start, end))
                continue;
            let matchedField = null;
            let matchedStart = -1;
            for (const field of sceneFields) {
                const index = field.text.indexOf(fragment);
                if (index >= 0 && !hasAsciiBoundaryIssue(field.text, index, index + fragment.length)) {
                    matchedField = field;
                    matchedStart = index;
                    break;
                }
            }
            if (!matchedField)
                continue;
            chosen.push({ start, end });
            hits.push({
                fragment,
                sceneKey: matchedField.key,
                sceneLabel: matchedField.label,
                fieldStart: matchedStart,
            });
        }
    }
    return hits;
}
function collectFieldHits(field, rawText, sceneFields) {
    const out = [];
    const seen = new Set();
    if (!rawText)
        return out;
    for (const clause of splitClauses(rawText)) {
        if (isDisclaimerClause(clause))
            continue;
        const core = field === 'whenToUse' ? stripPositiveLead(clause) : clause;
        if (!core || isDisclaimerClause(core))
            continue;
        for (const hit of findClauseMatches(core, sceneFields)) {
            const key = `${field}|${hit.fragment}|${hit.sceneKey}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            out.push({ ...hit, field });
        }
    }
    return out;
}
function findExceptionHits(exceptions, sceneFields) {
    const out = [];
    const seen = new Set();
    if (!exceptions)
        return out;
    for (const clause of splitClauses(exceptions)) {
        if (isDisclaimerClause(clause))
            continue;
        const core = stripExceptionLead(clause);
        if (!core || isDisclaimerClause(core))
            continue;
        const compact = core.replace(/\s+/g, '');
        if (compact.length < 2 || GENERIC_STOP_WORDS.has(compact))
            continue;
        if ([...compact].every(char => FUNCTION_CHARS.test(char)))
            continue;
        const hits = findClauseMatches(core, sceneFields);
        if (hits.length === 0)
            continue;
        const threshold = compact.length <= 3 ? 2 : Math.max(3, Math.min(8, Math.ceil(compact.length * 0.35)));
        const hit = hits.find(item => item.fragment.replace(/\s+/g, '').length >= threshold);
        if (!hit || seen.has(hit.fragment))
            continue;
        seen.add(hit.fragment);
        out.push(hit.fragment);
    }
    return out;
}
function uniqueHitsByFragment(hits) {
    const out = [];
    const seen = new Set();
    for (const hit of hits) {
        if (seen.has(hit.fragment))
            continue;
        seen.add(hit.fragment);
        out.push(hit);
    }
    return out;
}
function fieldLabel(field) {
    if (field === 'whenToUse')
        return '适用条件';
    if (field === 'name')
        return '名称';
    return '做法';
}
function evaluateMatch(candidate, scene) {
    const candidateGenreKeys = candidate.genres.map(genre => normalizeForMatch(genre)).filter(Boolean);
    let matchedGenres = [];
    let genreMismatch = false;
    if (candidateGenreKeys.length > 0 && scene.genres.length > 0) {
        scene.genres.forEach(genre => {
            const key = normalizeForMatch(genre);
            if (candidateGenreKeys.includes(key))
                matchedGenres.push(candidate.genres.find(item => normalizeForMatch(item) === key) || genre);
        });
        matchedGenres = uniqueStrings(matchedGenres);
        if (matchedGenres.length === 0)
            genreMismatch = true;
    }
    const hasWhenToUse = candidate.whenToUse.length > 0;
    let keywordHits = hasWhenToUse ? uniqueHitsByFragment(collectFieldHits('whenToUse', candidate.whenToUse, scene.fields)) : [];
    if (hasWhenToUse && keywordHits.length > 0) {
        // A long condition such as "对亲人说话、解释误会时" must not match only
        // through one generic two-character verb ("解释"). Accept a single short
        // hit only when the whole condition itself is concise (for example "雨夜"
        // or "对白"); otherwise require a 3+ character phrase or several hits.
        const compactCondition = normalizeForMatch(candidate.whenToUse).replace(/[，,。；;：:、！!？?\s]/g, '');
        const hasLongHit = keywordHits.some(hit => hit.fragment.replace(/\s+/g, '').length >= 3);
        if (!hasLongHit && keywordHits.length < 2 && compactCondition.length > 4)
            keywordHits = [];
    }
    let weakHits = [];
    if (!hasWhenToUse) {
        weakHits = uniqueHitsByFragment([
            ...collectFieldHits('name', candidate.name, scene.fields),
            ...collectFieldHits('practice', candidate.practice, scene.fields),
        ]);
    }
    let evidenceType = null;
    if (matchedGenres.length > 0 && (!hasWhenToUse || keywordHits.length > 0))
        evidenceType = 'structured';
    else if (keywordHits.length > 0)
        evidenceType = 'keyword';
    else if (!hasWhenToUse && weakHits.length > 0)
        evidenceType = 'weak';
    let score = 0;
    // Genre fit lifts priority but cannot substitute for matching the scene's
    // actual condition; otherwise a broad genre tag alone pulls in unrelated
    // advice that only shares a generic two-character verb.
    if (matchedGenres.length > 0)
        score += 6 + Math.min(3, matchedGenres.length);
    for (const hit of keywordHits) {
        score += Math.min(hit.fragment.replace(/\s+/g, '').length, 12) * 3;
    }
    for (const hit of weakHits) {
        score += Math.min(hit.fragment.replace(/\s+/g, '').length, 12);
    }
    const externalScore = Number(candidate.score);
    if (Number.isFinite(externalScore) && externalScore > 0) {
        score += Math.min(externalScore, 100) * 0.01;
    }
    const reasons = [];
    const matchPaths = [];
    const sourceSuffix = candidate.workTitle ? `（${candidate.workTitle}）` : '';
    reasons.push(`来源：${candidate.sourceLabel}${sourceSuffix}。`);
    if (genreMismatch) {
        reasons.push(`题材不匹配：候选限定「${candidate.genres.join('、')}」，本场题材为「${scene.genres.join('、')}」。`);
    }
    else if (matchedGenres.length > 0) {
        reasons.push(`题材匹配：本场题材命中「${matchedGenres.join('、')}」。`);
        for (const genre of matchedGenres)
            matchPaths.push(`genres:${genre}`);
    }
    if (keywordHits.length > 0) {
        for (const hit of keywordHits.slice(0, 4)) {
            reasons.push(`适用条件命中「${hit.fragment}」（候选${fieldLabel(hit.field)} → 本场${hit.sceneLabel}）。`);
            matchPaths.push(`${hit.field}→${hit.sceneKey}:${hit.fragment}`);
        }
        if (keywordHits.length > 4)
            reasons.push(`另有 ${keywordHits.length - 4} 处适用条件字面命中。`);
    }
    else if (weakHits.length > 0) {
        for (const hit of weakHits.slice(0, 3)) {
            reasons.push(`条目缺少适用条件；仅按${fieldLabel(hit.field)}中的字面片段「${hit.fragment}」作弱匹配（本场${hit.sceneLabel}）。`);
            matchPaths.push(`${hit.field}→${hit.sceneKey}:${hit.fragment}`);
        }
    }
    else if (!genreMismatch) {
        reasons.push(matchedGenres.length > 0
            ? '题材匹配，但适用条件未命中本场；不自动选用。'
            : '未命中本场题材、适用条件或名称/做法字面片段。');
    }
    return {
        genreMismatch,
        matchedGenres,
        hasWhenToUse,
        keywordHits,
        weakHits,
        evidenceType,
        score,
        reasons,
        matchPaths,
    };
}
function isActiveCandidate(candidate) {
    if (candidate.enabled === false) {
        return { ok: false, reason: '条目已停用或被关闭，不参与本次写作。' };
    }
    const status = normalizeForMatch(candidate.status);
    if (status === 'active' || status === 'enabled')
        return { ok: true, reason: '' };
    if (status === 'disabled')
        return { ok: false, reason: '条目已停用，未参与本次选用。' };
    if (status === 'candidate' || status === 'pending') {
        return { ok: false, reason: '条目仍待筛选启用，未参与本次选用。' };
    }
    if (status === 'inactive' || status === 'rejected') {
        return { ok: false, reason: '条目未启用，未参与本次选用。' };
    }
    if (!status)
        return { ok: true, reason: '' };
    return { ok: false, reason: `条目状态为「${candidate.status}」，未启用，不参与本次选用。` };
}
function checkScope(candidate, sceneWorkId) {
    if (candidate.scope === 'general')
        return { ok: true, reason: '' };
    if (candidate.scope === 'archive') {
        if (candidate.workId && candidate.workId !== sceneWorkId) {
            return { ok: false, reason: `原书参考属于作品「${candidate.workId}」，不是当前作品。` };
        }
        return { ok: true, reason: '' };
    }
    if (candidate.scope === 'work') {
        if (!candidate.workId || !sceneWorkId || candidate.workId !== sceneWorkId) {
            return { ok: false, reason: '该书专属写法属于其他作品或缺少作品归属，不能用于当前作品。' };
        }
        return { ok: true, reason: '' };
    }
    return { ok: false, reason: `未知作用域「${String(candidate.scope)}」，不参与本次选用。` };
}
function isFeedbackCandidate(candidate) {
    return candidate.source === 'feedback'
        || candidate.origin === 'apprentice-feedback'
        || candidate.feedbackId.length > 0
        || candidate.feedbackIds.length > 0;
}
function priorityFor(candidate, match, manual) {
    if (manual)
        return { priority: 6, tier: 'manual' };
    if (isFeedbackCandidate(candidate)) {
        if (candidate.scope === 'work')
            return { priority: 5, tier: 'work-feedback' };
        return { priority: 4, tier: 'general-feedback' };
    }
    if (candidate.source === 'archive')
        return { priority: 1, tier: 'archive' };
    if (match.matchedGenres.length > 0)
        return { priority: 4, tier: 'genre' };
    if (candidate.scope === 'work')
        return { priority: 3, tier: 'work' };
    return { priority: 2, tier: 'general' };
}
function declaredConflictTargets(candidate) {
    return uniqueStrings([
        ...asStringList(candidate.conflictsWith),
        ...asStringList(candidate.conflictWith),
    ]);
}
function declaresConflict(source, target) {
    const targets = declaredConflictTargets(source);
    return targets.includes(target.id) || targets.includes(`${target.source}:${target.id}`);
}
function conflictReason(a, b) {
    if (a.id === b.id && a.source === b.source)
        return '';
    const groupA = normalizeForMatch(a.conflictGroup);
    const groupB = normalizeForMatch(b.conflictGroup);
    if (groupA && groupB && groupA === groupB)
        return `同属冲突组「${a.conflictGroup}」`;
    if (declaresConflict(a, b) || declaresConflict(b, a))
        return '条目声明彼此互斥';
    return '';
}
function conflictComponents(list) {
    const visited = new Set();
    const components = [];
    for (let start = 0; start < list.length; start += 1) {
        if (visited.has(start))
            continue;
        visited.add(start);
        const stack = [start];
        const component = [];
        while (stack.length > 0) {
            const current = stack.pop();
            component.push(list[current]);
            for (let next = 0; next < list.length; next += 1) {
                if (visited.has(next))
                    continue;
                if (!conflictReason(list[current].candidate, list[next].candidate))
                    continue;
                visited.add(next);
                stack.push(next);
            }
        }
        if (component.length > 1)
            components.push(component);
    }
    return components;
}
function describeComponentConflict(component) {
    const parts = [];
    const groups = uniqueStrings(component.map(item => item.candidate.conflictGroup).filter(Boolean));
    for (const group of groups) {
        const key = normalizeForMatch(group);
        const count = component.filter(item => normalizeForMatch(item.candidate.conflictGroup) === key).length;
        if (count > 1)
            parts.push(`同属冲突组「${group}」`);
    }
    let explicit = false;
    for (let i = 0; i < component.length; i += 1) {
        for (let j = i + 1; j < component.length; j += 1) {
            if (declaresConflict(component[i].candidate, component[j].candidate) || declaresConflict(component[j].candidate, component[i].candidate)) {
                explicit = true;
            }
        }
    }
    if (explicit)
        parts.push('条目声明彼此互斥');
    return parts.length > 0 ? parts.join('、') : '条目彼此冲突';
}
function cloneCandidateWithPaths(candidate, paths) {
    return { ...candidate, matchPaths: [...paths] };
}
function toSelectedTechnique(item) {
    const base = cloneCandidateWithPaths(item.candidate, item.matchPaths);
    const out = {
        ...base,
        manual: item.manual,
        priority: item.priority,
        reasons: item.reasons.length > 0 ? [...item.reasons] : [item.decisionReason],
        overrideException: item.overrideException,
        match: {
            score: roundScore(item.score),
            tier: item.tier,
            evidenceType: item.manual ? 'manual' : item.evidenceType,
        },
    };
    if (item.warning)
        out.warning = item.warning;
    return out;
}
export function selectTechniques(input) {
    const rawInput = input && typeof input === 'object' ? input : {};
    const scene = normalizeScene(rawInput.scene);
    const inputCandidates = Array.isArray(rawInput.candidates) ? rawInput.candidates : [];
    const selectedSet = makeIdSet(rawInput.selectedIds);
    const excludedSet = makeIdSet(rawInput.excludedIds);
    const overrideSet = makeIdSet(rawInput.overrideExceptionIds);
    const maxAutomatic = rawInput.maxAutomatic === undefined || rawInput.maxAutomatic === null || !Number.isFinite(Number(rawInput.maxAutomatic))
        ? DEFAULT_MAX_AUTOMATIC
        : Math.max(0, Math.floor(Number(rawInput.maxAutomatic)));
    const prepared = [];
    const seen = new Map();
    const duplicateDecisions = [];
    for (const raw of inputCandidates) {
        if (!raw || typeof raw !== 'object')
            continue;
        const candidate = normalizeCandidate(raw, scene.workId);
        if (!candidate.id)
            continue;
        const key = `${candidate.source}\u0000${candidate.id}`;
        const existing = seen.get(key);
        if (existing) {
            existing.candidate.matchPaths = uniqueStrings([...existing.candidate.matchPaths, ...candidate.matchPaths]);
            duplicateDecisions.push({
                id: candidate.id,
                source: candidate.source,
                name: candidate.name || candidate.id,
                status: 'duplicate',
                reason: '同一来源的同一条记录经多路命中，已合并 matchPaths，仅注入一次。',
            });
            continue;
        }
        const entry = { candidate, index: prepared.length };
        prepared.push(entry);
        seen.set(key, entry);
    }
    // 2) Eligibility, manual/auto matching and per-item decisions.
    const evaluated = [];
    for (const { candidate, index } of prepared) {
        const manual = idMatches(selectedSet, candidate);
        const item = {
            candidate,
            index,
            manual,
            finalStatus: 'no-match',
            decisionReason: '',
            warning: '',
            overrideException: false,
            priority: 0,
            tier: '',
            score: 0,
            evidenceType: 'manual',
            reasons: [],
            matchPaths: [...candidate.matchPaths],
            optionalReason: '',
            conflictWith: [],
            pool: false,
        };
        if (idMatches(excludedSet, candidate)) {
            item.finalStatus = 'excluded';
            item.reasons = [manual
                    ? '已被本次排除；排除优先于手选，因此本次不发送。'
                    : '已被本次排除，不参与自动选用。'];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        const scope = checkScope(candidate, scene.workId);
        if (!scope.ok) {
            item.finalStatus = 'out-of-scope';
            item.reasons = [manual ? `手选越界，未能采用：${scope.reason}` : scope.reason];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        const active = isActiveCandidate(candidate);
        if (!active.ok) {
            item.finalStatus = 'inactive';
            item.reasons = [manual ? `手选未采用：${active.reason}` : active.reason];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        const match = evaluateMatch(candidate, scene);
        const priority = priorityFor(candidate, match, manual);
        item.priority = priority.priority;
        item.tier = priority.tier;
        item.score = match.score;
        item.matchPaths = uniqueStrings([...candidate.matchPaths, ...match.matchPaths]);
        if (manual) {
            item.evidenceType = 'manual';
            const exceptionHits = findExceptionHits(candidate.exceptions, scene.fields);
            const baseReasons = ['作者本次手选，优先级最高。', ...match.reasons];
            if (match.genreMismatch)
                baseReasons.push('注意：该条题材与本章不同，仍按作者手选保留。');
            if (exceptionHits.length > 0) {
                const hitText = exceptionHits.map(hit => `「${hit}」`).join('');
                if (!idMatches(overrideSet, candidate)) {
                    item.finalStatus = 'exception';
                    const reason = `手选「${candidate.name || candidate.id}」命中例外条件${hitText}，已阻止本次使用；如确需使用，请在本次明确覆盖该例外。`;
                    item.decisionReason = reason;
                    item.reasons = [reason, ...match.reasons];
                    item.reasons.push('作者本次明确覆盖该例外后，才会放行这一条。');
                    evaluated.push(item);
                    continue;
                }
                item.overrideException = true;
                item.warning = `命中例外条件${hitText}，已按作者本次明确选择覆盖该例外。`;
                baseReasons.push(item.warning);
            }
            item.reasons = baseReasons;
            item.finalStatus = 'selected';
            item.decisionReason = `作者本次手选${item.overrideException ? '（已明确覆盖例外）' : ''}：${candidate.sourceLabel}${candidate.workTitle ? `（${candidate.workTitle}）` : ''}。`;
            evaluated.push(item);
            continue;
        }
        item.evidenceType = match.evidenceType || 'weak';
        if (candidate.autoEligible === false) {
            item.finalStatus = 'counterexample';
            item.reasons = [
                candidate.autoBlockedReason || '该条属于反例、未确认改稿或其他不可自动选用的经验，仅保留供作者查看。',
            ];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        if (match.genreMismatch) {
            item.finalStatus = 'out-of-scope';
            item.reasons = [
                `题材不适用：候选限定「${candidate.genres.join('、')}」，本场题材为「${scene.genres.join('、')}」，不参与自动选用。`,
            ];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        const exceptionHits = findExceptionHits(candidate.exceptions, scene.fields);
        if (exceptionHits.length > 0) {
            const hitText = exceptionHits.map(hit => `「${hit}」`).join('');
            item.finalStatus = 'exception';
            item.reasons = [`命中例外条件${hitText}，按例外规则不作为本次自动参考。`, ...match.reasons];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        if (match.evidenceType === null) {
            item.finalStatus = 'no-match';
            item.reasons = ['本场没有命中候选题材、适用条件或名称/做法字面片段，未自动选用。'];
            item.decisionReason = item.reasons[0];
            evaluated.push(item);
            continue;
        }
        item.evidenceType = match.evidenceType;
        item.reasons = match.reasons;
        item.finalStatus = 'selected';
        item.pool = true;
        evaluated.push(item);
    }
    // A single shared generic bigram ("试探" mentioned in a battle chapter's
    // relationship note) should not pull an unrelated dinner-table technique in
    // beside much stronger matches. Keep automatic picks relative to the best
    // match for this scene; a lone weak match still survives on its own.
    const autoPool = evaluated.filter(item => !item.manual && item.finalStatus === 'selected' && item.pool);
    if (autoPool.length > 1) {
        const topScore = Math.max(...autoPool.map(item => item.score));
        const threshold = Math.max(1, topScore * 0.55);
        for (const item of autoPool) {
            // Old entries without whenToUse/exceptions are explicitly allowed to
            // stand on a weak name/practice match; the relative cutoff only removes
            // weak contextual matches from entries that do declare conditions.
            if (item.evidenceType === 'weak')
                continue;
            if (item.score + 1e-9 >= threshold)
                continue;
            item.pool = false;
            item.finalStatus = 'no-match';
            const note = `本场匹配分 ${roundScore(item.score)} 明显低于最相关写法（${roundScore(topScore)}），不自动凑入本次请求。`;
            item.reasons = [...item.reasons, note];
            item.decisionReason = note;
        }
    }
    const conflicts = [];
    const manualSelected = evaluated.filter(item => item.manual && item.finalStatus === 'selected');
    // 3) Manual vs manual: both are author choices, so keep all and report it.
    for (const component of conflictComponents(manualSelected)) {
        const ids = component.map(item => item.candidate.id);
        const relation = describeComponentConflict(component);
        conflicts.push({
            ids,
            reason: `多项手选存在冲突（${relation}）；按手选优先全部保留，请作者核对。`,
        });
        for (const item of component) {
            const others = component.filter(other => other !== item).map(other => `「${other.candidate.name || other.candidate.id}」`).join('');
            item.reasons.push(`与手选${others}冲突（${relation}）；手选均保留，未让自动项替代。`);
        }
    }
    // 4) Automatic candidates that conflict with a manual pick always yield.
    let remainingPool = evaluated.filter(item => item.pool);
    for (const item of remainingPool) {
        const blockers = manualSelected.filter(manualItem => conflictReason(item.candidate, manualItem.candidate));
        if (blockers.length === 0)
            continue;
        const blockerNames = blockers.map(blocker => `「${blocker.candidate.name || blocker.candidate.id}」`).join('');
        const relation = uniqueStrings(blockers.map(blocker => conflictReason(item.candidate, blocker.candidate))).join('、');
        item.pool = false;
        item.finalStatus = 'optional';
        item.conflictWith = blockers.map(blocker => blocker.candidate.id);
        item.optionalReason = `与作者手选${blockerNames}存在冲突（${relation || '彼此互斥'}）；自动项让位于手选，仅列为可选，未自动发送。`;
        conflicts.push({
            ids: [...blockers.map(blocker => blocker.candidate.id), item.candidate.id],
            reason: `自动项「${item.candidate.name || item.candidate.id}」与手选${blockerNames}冲突（${relation || '彼此互斥'}）；手选保留，自动项列为可选。`,
        });
    }
    remainingPool = remainingPool.filter(item => item.pool);
    // 5) Automatic conflicts: compare priority first, then match score. Equal
    // top priority + equal top score means the group stays optional (not sent).
    for (const component of conflictComponents(remainingPool)) {
        const ids = component.map(item => item.candidate.id);
        const relation = describeComponentConflict(component);
        const topPriority = Math.max(...component.map(item => item.priority));
        const topPriorityItems = component.filter(item => item.priority === topPriority);
        const topScore = Math.max(...topPriorityItems.map(item => item.score));
        const winners = topPriorityItems.filter(item => Math.abs(item.score - topScore) < 1e-9);
        for (const item of component)
            item.pool = false;
        if (winners.length === 1) {
            const winner = winners[0];
            winner.finalStatus = 'selected';
            for (const loser of component) {
                if (loser === winner)
                    continue;
                loser.finalStatus = 'optional';
                loser.conflictWith = [winner.candidate.id];
                const scoreNote = loser.priority === winner.priority ? '匹配分更高' : '优先级更高';
                loser.optionalReason = `与「${winner.candidate.name || winner.candidate.id}」存在冲突（${relation}）；对方${scoreNote}，本条保留为本次可选，未自动发送。`;
            }
            conflicts.push({
                ids,
                reason: `存在冲突（${relation}），按优先级与匹配分择优保留「${winner.candidate.name || winner.candidate.id}」；其余列为可选。`,
            });
        }
        else {
            const winnerIds = winners.map(item => item.candidate.id);
            for (const item of component) {
                item.finalStatus = 'optional';
                item.conflictWith = component.filter(other => other !== item).map(other => other.candidate.id);
                if (winners.includes(item)) {
                    const others = winners.filter(other => other !== item).map(other => `「${other.candidate.name || other.candidate.id}」`).join('');
                    item.optionalReason = `与${others}同属最高优先级且匹配分相同，无法区分；均列为可选，未自动发送。`;
                }
                else {
                    item.optionalReason = '所在冲突组存在无法区分的同级并列项；本条列为可选，未自动发送。';
                }
            }
            conflicts.push({
                ids: uniqueStrings([...ids, ...winnerIds]),
                reason: `存在冲突（${relation}），最高优先级内匹配分相同，无法区分；全部列为可选，不自动发送。`,
            });
        }
    }
    for (const item of remainingPool) {
        if (item.pool) {
            item.pool = false;
            item.finalStatus = 'selected';
        }
    }
    // 6) Trim only automatic selections; manual selections never count against
    // maxAutomatic and are never displaced by automatic items.
    const autoSelectable = evaluated
        .filter(item => !item.manual && item.finalStatus === 'selected')
        .sort((a, b) => {
        if (b.priority !== a.priority)
            return b.priority - a.priority;
        if (Math.abs(b.score - a.score) > 1e-9)
            return b.score - a.score;
        return a.index - b.index;
    });
    autoSelectable.forEach((item, index) => {
        if (index < maxAutomatic)
            return;
        item.finalStatus = 'trimmed';
        item.conflictWith = [];
        item.optionalReason = `本次自动选用上限为 ${maxAutomatic} 条；按优先级和匹配分排序后超出上限，已截去，仅保留为可选。`;
        item.decisionReason = item.optionalReason;
    });
    const selected = [];
    for (const item of manualSelected)
        selected.push(toSelectedTechnique(item));
    for (const item of autoSelectable) {
        if (item.finalStatus === 'selected')
            selected.push(toSelectedTechnique(item));
    }
    const optional = [];
    for (const item of evaluated) {
        if (item.finalStatus !== 'optional')
            continue;
        const base = cloneCandidateWithPaths(item.candidate, item.matchPaths);
        optional.push({
            ...base,
            reason: item.optionalReason || '与本次其他写法冲突，保留为可选，未自动发送。',
            conflictWith: [...item.conflictWith],
        });
    }
    const decisions = [];
    for (const item of evaluated) {
        let reason = item.decisionReason;
        if (item.finalStatus === 'selected' && !item.manual) {
            reason = `自动选用：${item.reasons.join('；')}`;
        }
        else if (item.finalStatus === 'optional' || item.finalStatus === 'trimmed') {
            reason = item.optionalReason || item.decisionReason || '本次未自动发送。';
        }
        else if (!reason) {
            reason = item.reasons.join('；') || '本次未选用。';
        }
        const decision = {
            id: item.candidate.id,
            source: item.candidate.source,
            name: item.candidate.name || item.candidate.id,
            status: item.finalStatus,
            reason,
        };
        if (item.warning)
            decision.warning = item.warning;
        decisions.push(decision);
    }
    decisions.push(...duplicateDecisions);
    const countStatus = (status) => decisions.filter(decision => decision.status === status).length;
    const selectedManual = selected.filter(item => item.manual).length;
    const stats = {
        total: inputCandidates.length,
        totalCandidates: inputCandidates.length,
        unique: prepared.length,
        uniqueCandidates: prepared.length,
        duplicates: duplicateDecisions.length,
        selected: selected.length,
        selectedManual,
        selectedAutomatic: selected.length - selectedManual,
        optional: optional.length,
        trimmed: countStatus('trimmed'),
        conflicts: conflicts.length,
        excluded: countStatus('excluded'),
        inactive: countStatus('inactive'),
        outOfScope: countStatus('out-of-scope'),
        exception: countStatus('exception'),
        counterexample: countStatus('counterexample'),
        noMatch: countStatus('no-match'),
        maxAutomatic,
    };
    return { selected, optional, decisions, conflicts, stats };
}
export const SELECT_TECHNIQUE_LIMITS = Object.freeze({
    defaultMaxAutomatic: DEFAULT_MAX_AUTOMATIC,
    maxArchiveCandidates: MAX_ARCHIVE_CANDIDATES,
});
