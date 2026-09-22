// 六个完整姿态，所有数值均为逻辑关节角度（degree）。
// 左右方向统一：增大上关节向前摆，增大下关节向上抬。
// 站立保留一定屈腿量，为身体升高留出空间；90° 复位仍保留为独立操作。
export const poses = Object.freeze({
  stand: Object.freeze({ LFU: 90, LFD: 115, LMU: 90, LMD: 115, LBU: 90, LBD: 110, RFU: 90, RFD: 120, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  lieDown: Object.freeze({ LFU: 90, LFD: 170, LMU: 90, LMD: 170, LBU: 90, LBD: 165, RFU: 90, RFD: 170, RMU: 90, RMD: 170, RBU: 90, RBD: 160 }),
  liftLeftFront: Object.freeze({ LFU: 90, LFD: 180, LMU: 90, LMD: 115, LBU: 90, LBD: 110, RFU: 90, RFD: 120, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  liftRightFront: Object.freeze({ LFU: 90, LFD: 115, LMU: 90, LMD: 115, LBU: 90, LBD: 110, RFU: 90, RFD: 180, RMU: 90, RMD: 115, RBU: 90, RBD: 105 }),
  lowerBody: Object.freeze({ LFU: 90, LFD: 140, LMU: 90, LMD: 140, LBU: 90, LBD: 135, RFU: 90, RFD: 145, RMU: 90, RMD: 140, RBU: 90, RBD: 130 }),
  raiseBody: Object.freeze({ LFU: 90, LFD: 80, LMU: 90, LMD: 80, LBU: 90, LBD: 70, RFU: 90, RFD: 90, RMU: 90, RMD: 80, RBU: 90, RBD: 70 }),
});

export const poseOptions = Object.freeze([
  { id: 'stand', label: '站立' },
  { id: 'lieDown', label: '趴下' },
  { id: 'liftLeftFront', label: '抬左前腿' },
  { id: 'liftRightFront', label: '抬右前腿' },
  { id: 'lowerBody', label: '身体降低' },
  { id: 'raiseBody', label: '身体升高' },
].map(Object.freeze));
