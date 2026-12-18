// Sixseven Hub — Subject Manifests, Deterministic Shuffling & Data Loaders

export const MD3_DEFAULT_SUBJECTS = [
  { id: "surgery", label: "Surgery" },
  { id: "obgy", label: "OBGY" },
  { id: "internal_medicine", label: "Internal Medicine" },
  { id: "paediatric", label: "Paediatric" },
  { id: "radiology", label: "Radiology" }
];

export const MD4_DEFAULT_SUBJECTS = [
  { id: "psychiatry", label: "Psychiatry" },
  { id: "ent", label: "Otorhinolaryngology" },
  { id: "ophthalmology", label: "Ophthalmology" },
  { id: "anesthesia", label: "Anesthesia" },
  { id: "community_medicine", label: "Community Medicine" }
];

export const MD5_DEFAULT_SUBJECTS = [
  { id: "surgery", label: "Surgery" },
  { id: "obgy", label: "OBGY" },
  { id: "internal_medicine", label: "Internal Medicine" },
  { id: "paediatric", label: "Paediatric" },
  { id: "orthopedic", label: "Orthopedic" }
];

export const MD4_IDS = new Set(MD4_DEFAULT_SUBJECTS.map((s) => s.id));

export function createDataStore() {
  return {
    subjects: [
      ...MD5_DEFAULT_SUBJECTS,
      ...MD3_DEFAULT_SUBJECTS,
      ...MD4_DEFAULT_SUBJECTS
    ],
    yearSubjectMap: {
      MD1: [],
      MD2: [],
      MD3: [...MD3_DEFAULT_SUBJECTS],
      MD4: [...MD4_DEFAULT_SUBJECTS],
      MD5: [...MD5_DEFAULT_SUBJECTS]
    },
    questionBank: {},
    revisionBank: {
      MD1: {},
      MD2: {},
      MD3: {},
      MD4: {},
      MD5: {}
    }
  };
}

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededRandom(seed) {
  let state = seed || 1;
  return function () {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getShuffledQuestion(question, syncKey) {
  if (!question || !Array.isArray(question.options) || question.options.length === 0) {
    return question;
  }
  const rand = seededRandom(hashSeed(String(syncKey || question.q || "")));
  const indexed = question.options.map((text, originalIndex) => ({
    text,
    isCorrect: originalIndex === question.correct
  }));

  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }

  const labels = ["A", "B", "C", "D"];
  const options = indexed.map((entry, idx) => {
    const stripped = String(entry.text).replace(/^[A-D]\)\s*/, "");
    return `${labels[idx]}) ${stripped}`;
  });

  const correct = indexed.findIndex((entry) => entry.isCorrect);

  return {
    ...question,
    options,
    correct: correct >= 0 ? correct : question.correct
  };
}

export function cleanTopicLabel(rawTitle, fallbackIndex = 0) {
  const base = String(rawTitle || "").trim();
  const stripped = base.replace(/^\s*\d+\s*[.)\-:]\s*/, "").trim();
  return stripped || base || `Topic ${fallbackIndex + 1}`;
}

export function getTopicTitle(topicObj, fallbackIndex = 0) {
  const raw = topicObj?.topic || topicObj?.name || topicObj?.title || `Topic ${fallbackIndex + 1}`;
  return cleanTopicLabel(raw, fallbackIndex);
}

export function getQuestionPoints(item, colIndex = 0) {
  if (item && typeof item.pts === "number" && !Number.isNaN(item.pts)) {
    return item.pts;
  }
  const defaults = [10, 20, 30, 40, 50];
  return defaults[colIndex] ?? 10;
}

export function getSubjectLabel(store, id) {
  return store.subjects.find((s) => s.id === id)?.label || id || "Subject";
}

export function getSubjectsForYear(store, yearCode) {
  const list = store.yearSubjectMap[yearCode];
  return Array.isArray(list) ? list : [];
}

export function hasQuestionsForSubject(store, subjectId) {
  const bankList = store.questionBank[subjectId];
  return Array.isArray(bankList) && bankList.some((t) => Array.isArray(t?.questions) && t.questions.length > 0);
}

export function getTopicsForSubject(store, subjectId) {
  const bankList = store.questionBank[subjectId];
  return Array.isArray(bankList) && bankList.length > 0 ? bankList : [];
}

export function getRevisionSubjectsForYear(store, yearCode) {
  const mapped = store.revisionBank[yearCode] || {};
  const mappedKeys = Object.keys(mapped);
  if (mappedKeys.length > 0) {
    return mappedKeys.map((id) => {
      const found = store.subjects.find((s) => s.id === id);
      return {
        id,
        label:
          mapped[id]?.label ||
          found?.label ||
          id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      };
    });
  }
  return getSubjectsForYear(store, yearCode);
}

export function getRevisionTopics(store, yearCode, subjectId) {
  const revSubj = store.revisionBank[yearCode]?.[subjectId];
  if (revSubj && Array.isArray(revSubj.topics) && revSubj.topics.length > 0) {
    return revSubj.topics;
  }
  return getTopicsForSubject(store, subjectId);
}

export async function loadSubjectsManifest(store, currentSelectedSubject, onSelectFallback) {
  try {
    const res = await fetch("./subjects.json", { cache: "no-store" });
    if (!res.ok) return;
    const manifest = await res.json();
    if (!Array.isArray(manifest) || manifest.length === 0) return;

    const valid = manifest.filter((item) => item && typeof item.id === "string" && typeof item.label === "string");
    if (valid.length === 0) return;

    const mergedMap = new Map(store.subjects.map((s) => [s.id, s]));
    valid.forEach((item) => mergedMap.set(item.id, { id: item.id, label: item.label }));
    store.subjects = Array.from(mergedMap.values());

    const explicitMd3 = valid.filter((item) => item.year === "MD3");
    const explicitMd4 = valid.filter((item) => item.year === "MD4" || MD4_IDS.has(item.id));
    const explicitMd5 = valid.filter((item) => item.year === "MD5");
    const hasExplicitYears = explicitMd3.length > 0 || explicitMd4.length > 0 || explicitMd5.length > 0;

    if (hasExplicitYears) {
      store.yearSubjectMap.MD3 = explicitMd3.length > 0 ? explicitMd3 : [...MD3_DEFAULT_SUBJECTS];
      store.yearSubjectMap.MD4 = explicitMd4.length > 0 ? explicitMd4 : [...MD4_DEFAULT_SUBJECTS];
      store.yearSubjectMap.MD5 = explicitMd5.length > 0 ? explicitMd5 : [...MD5_DEFAULT_SUBJECTS];
    } else {
      const md4Fallback = valid.filter((item) => MD4_IDS.has(item.id));
      const md5Fallback = valid.filter((item) => !MD4_IDS.has(item.id));
      store.yearSubjectMap.MD3 = [...MD3_DEFAULT_SUBJECTS];
      store.yearSubjectMap.MD4 = md4Fallback.length > 0 ? md4Fallback : [...MD4_DEFAULT_SUBJECTS];
      store.yearSubjectMap.MD5 = md5Fallback.length > 0 ? md5Fallback : [...MD5_DEFAULT_SUBJECTS];
    }

    const visiblePool = [
      ...store.yearSubjectMap.MD3,
      ...store.yearSubjectMap.MD4,
      ...store.yearSubjectMap.MD5
    ];
    if (visiblePool.length > 0 && !visiblePool.some((s) => s.id === currentSelectedSubject)) {
      onSelectFallback?.(visiblePool[0].id);
    }
  } catch (_) {}
}

export async function loadAllSubjectQuestionFiles(store) {
  await Promise.all(
    store.subjects.map(async (subj) => {
      try {
        const res = await fetch(`./${subj.id}.json`, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            store.questionBank[subj.id] = data;
          }
        }
      } catch (_) {}
    })
  );
}

export async function loadRevisionManifestAndFiles(store) {
  try {
    let mapData = null;
    const mapRes = await fetch("./revision/revision_map.json", { cache: "no-store" });
    if (mapRes.ok) {
      mapData = await mapRes.json();
    } else {
      const fallbackRes = await fetch("./revision/index.json", { cache: "no-store" });
      if (fallbackRes.ok) {
        mapData = await fallbackRes.json();
      }
    }
    if (!mapData || typeof mapData !== "object") return;

    const years = ["MD1", "MD2", "MD3", "MD4", "MD5"];
    await Promise.all(
      years.map(async (yr) => {
        const entries = Array.isArray(mapData[yr]) ? mapData[yr] : [];
        if (entries.length === 0) return;

        const existingSubjects = Array.isArray(store.yearSubjectMap[yr]) ? store.yearSubjectMap[yr] : [];
        const subjectMap = new Map(existingSubjects.map((s) => [s.id, s]));
        entries.forEach((e) => {
          if (e && e.id) {
            subjectMap.set(e.id, {
              id: e.id,
              label: e.label || e.title || subjectMap.get(e.id)?.label || e.id
            });
          }
        });
        store.yearSubjectMap[yr] = Array.from(subjectMap.values());

        await Promise.all(
          entries.map(async (entry) => {
            if (!entry || !entry.id) return;
            const entryLabel = entry.label || entry.title || getSubjectLabel(store, entry.id);
            const topicsCollected = [];
            const fileList = Array.isArray(entry.files) && entry.files.length > 0
              ? entry.files
              : (entry.file ? [entry.file] : []);

            for (const filePath of fileList) {
              try {
                const normalized = String(filePath)
                  .replace(/^\.?\//, "")
                  .replace(/^revision\//, "");
                const fRes = await fetch(`./revision/${normalized}`, { cache: "no-store" });
                if (fRes.ok) {
                  const fJson = await fRes.json();
                  if (Array.isArray(fJson)) {
                    topicsCollected.push(...fJson);
                  } else if (fJson && Array.isArray(fJson.topics)) {
                    topicsCollected.push(...fJson.topics);
                  } else if (fJson && Array.isArray(fJson.questions)) {
                    topicsCollected.push(fJson);
                  }
                }
              } catch (_) {}
            }

            if (topicsCollected.length > 0) {
              store.revisionBank[yr][entry.id] = {
                label: entryLabel,
                topics: topicsCollected
              };
            }
          })
        );
      })
    );
  } catch (_) {}
}
