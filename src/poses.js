// 六个完整姿态，所有数值均为 SG90 角度（degree）。
// 左右下舵机安装方向不同，不能直接使用相同角度。
// 站立保留一定屈腿量，为身体升高留出空间；90° 复位仍保留为独立操作。
export const poses = Object.freeze({
  stand: Object.freeze({ LFU: 90, LFD: 65, LMU: 90, LMD: 65, LBU: 90, LBD: 70, RFU: 90, RFD: 120, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  lieDown: Object.freeze({ LFU: 90, LFD: 10, LMU: 90, LMD: 10, LBU: 90, LBD: 15, RFU: 90, RFD: 170, RMU: 90, RMD: 170, RBU: 90, RBD: 160 }),
  liftLeftFront: Object.freeze({ LFU: 90, LFD: 0, LMU: 90, LMD: 65, LBU: 90, LBD: 70, RFU: 90, RFD: 120, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  liftRightFront: Object.freeze({ LFU: 90, LFD: 65, LMU: 90, LMD: 65, LBU: 90, LBD: 70, RFU: 90, RFD: 180, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  lowerBody: Object.freeze({ LFU: 90, LFD: 40, LMU: 90, LMD: 40, LBU: 90, LBD: 45, RFU: 90, RFD: 145, RMU: 90, RMD: 140, RBU: 90, RBD: 130 }),
  raiseBody: Object.freeze({ LFU: 90, LFD: 100, LMU: 90, LMD: 100, LBU: 90, LBD: 110, RFU: 90, RFD: 90, RMU: 90, RMD: 80, RBU: 90, RBD: 70 }),
});

export const poseOptions = Object.freeze([
  { id: 'stand', label: '站立' },
  { id: 'lieDown', label: '趴下' },
  { id: 'liftLeftFront', label: '抬左前腿' },
  { id: 'liftRightFront', label: '抬右前腿' },
  { id: 'lowerBody', label: '身体降低' },
  { id: 'raiseBody', label: '身体升高' },
].map(Object.freeze));
