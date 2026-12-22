import { BufferAttribute, ExtrudeGeometry, Shape, ShapeGeometry, type BufferGeometry } from 'three';

// Flat things with round corners: the parts of the laptop, the terminals and the tickets.

function roundedRect(width: number, height: number, radius: number): Shape {
  const x = width / 2;
  const y = height / 2;
  const shape = new Shape();
  shape.moveTo(-x + radius, -y);
  shape.lineTo(x - radius, -y).absarc(x - radius, -y + radius, radius, -Math.PI / 2, 0, false);
  shape.lineTo(x, y - radius).absarc(x - radius, y - radius, radius, 0, Math.PI / 2, false);
  shape.lineTo(-x + radius, y).absarc(-x + radius, y - radius, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-x, -y + radius).absarc(-x + radius, -y + radius, radius, Math.PI, Math.PI * 1.5, false);
  return shape;
}

// Its middle at the origin, its face toward +z, its edges softened by `bevel`.
export function slab(width: number, height: number, depth: number, radius: number, bevel = 0.012): BufferGeometry {
  const shape = roundedRect(width - bevel * 2, height - bevel * 2, Math.max(0.001, radius - bevel));
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  return geometry.translate(0, 0, -depth / 2 + bevel);
}

// A face to put a picture on, which fills it from edge to edge.
export function face(width: number, height: number, radius: number): BufferGeometry {
  const geometry = new ShapeGeometry(roundedRect(width, height, radius), 12);
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let index = 0; index < position.count; index++) {
    uv[index * 2] = position.getX(index) / width + 0.5;
    uv[index * 2 + 1] = position.getY(index) / height + 0.5;
  }
  return geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
