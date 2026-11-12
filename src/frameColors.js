// Finder-inspired labels with darker selected states for a light timeline.
export const frameColors = Object.freeze([
  { id: 'blue', label: '蓝色（默认）', fill: '#73a7ef', stroke: '#3b82d6', selected: '#2563eb', border: '#1d4ed8', tint: '#eff6ff', ring: '#93c5fd' },
  { id: 'red', label: '红色', fill: '#ff6961', stroke: '#dd4942', selected: '#df4038', border: '#b32d28', tint: '#fff1f0', ring: '#ffb4af' },
  { id: 'orange', label: '橙色', fill: '#ffac4a', stroke: '#e58a22', selected: '#e58416', border: '#b66812', tint: '#fff6e9', ring: '#ffd294' },
  { id: 'yellow', label: '黄色', fill: '#f5ce46', stroke: '#c49b21', selected: '#d5ac22', border: '#997a14', tint: '#fffbe5', ring: '#f1d978' },
  { id: 'green', label: '绿色', fill: '#5fc878', stroke: '#35a450', selected: '#289c46', border: '#187732', tint: '#eefaf1', ring: '#9edcad' },
  { id: 'purple', label: '紫色', fill: '#bd83e0', stroke: '#9b57c5', selected: '#9a4fc5', border: '#77369b', tint: '#f8effd', ring: '#d8b3ee' },
].map(Object.freeze));
export const frameColor = id => frameColors.find(color => color.id === id);
