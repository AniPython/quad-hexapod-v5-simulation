import { Vector3 } from 'three';

// Display: X right, Y forward, Z up. Three.js world: X right, Y up, -Z forward.
export const displayToWorld = ({ x, y, z }) => new Vector3(x, z, -y);
export const worldToDisplay = ({ x, y, z }) => new Vector3(x, -z, y);

// Quad CAD uses X forward / Y left; hexapod CAD already uses display axes.
export const footToDisplay = (robot, { x, y, z }) => robot.id === 'quad'
  ? new Vector3(-y, x, z) : new Vector3(x, y, z);
export const displayToFoot = (robot, { x, y, z }) => robot.id === 'quad'
  ? new Vector3(y, -x, z) : new Vector3(x, y, z);
