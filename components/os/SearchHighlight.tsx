import React from 'react';
import { highlightSegments, searchSnippet } from '../../utils/searchHighlight';

/** 搜索结果里的文字，命中的词加底色。snippet 只取命中处附近的一段。 */
const SearchHighlight = React.memo(function SearchHighlight({ text, query, snippet = false, fuzzy = false }: { text: string; query: string; snippet?: boolean; fuzzy?: boolean }) {
  const segments = snippet ? searchSnippet(text, query) : highlightSegments(text, query, fuzzy);
  return <>{segments.map((segment, index) => segment.hit
    ? <mark key={index} className="rounded-sm bg-amber-200 text-slate-900">{segment.text}</mark>
    : segment.text)}</>;
});

export default SearchHighlight;
