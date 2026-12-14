// happy-dom has no `document.elementsFromPoint`; the list keyboard navigation
// uses it to find sticky rows over the selected row. Nothing is drawn in
// tests, so no element covers any point.
document.elementsFromPoint = () => [];
