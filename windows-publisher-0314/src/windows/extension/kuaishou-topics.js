// Shared by the manual editor and MCP jobs at the point the caption is rendered.
(() => {
  const limit = 4;
  const tokens = /https?:\/\/[^\s]+|[#＃]([^\s#＃.,!?;:，。！？；：、（）()【】《》“”"']+)/gu;
  const key = name => name.normalize("NFKC").toLowerCase();

  function count(text) {
    let total = 0;
    for (const match of text.matchAll(tokens)) if (match[1]) total++;
    return total;
  }

  function caption(body, tags) {
    const chosen = new Set();
    function keep(name) {
      const id = key(name);
      if (chosen.size >= limit || chosen.has(id)) return false;
      chosen.add(id);
      return true;
    }
    // Preserve words in the user's prose when an inline marker exceeds the limit.
    const prose = body.join(" ").replace(tokens, (raw, name) =>
      !name || keep(name) ? raw : name);
    const parts = [prose];
    for (const tag of tags) {
      // Accept topic lists containing adjacent hashes as well as separate entries.
      for (const segment of tag.split(/[#＃]/u)) {
        const candidate = "#" + segment.trim();
        const token = candidate.matchAll(tokens).next().value;
        if (token?.[1] && keep(token[1])) parts.push(candidate);
      }
    }
    return parts.filter(Boolean).join(" ");
  }

  globalThis.yingxuKuaishouTopics = Object.freeze({limit, count, caption});
})();
