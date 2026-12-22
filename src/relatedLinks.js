// 按显示顺序填写 “按钮名称”: “跳转地址”，以下地址为占位链接。
const relatedLinks = {
  '购买四足机器人': 'https://item.taobao.com/item.htm?ft=t&id=888872820389',
  '购买六足机器人': 'https://item.taobao.com/item.htm?ft=t&id=1107540123491',
};

const menu = document.querySelector('#related-links');
for (const [label, url] of Object.entries(relatedLinks)) {
  const link = document.createElement('a');
  link.className = 'link-button';
  link.textContent = label;
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.addEventListener('click', () => menu.hidePopover());
  menu.append(link);
}
