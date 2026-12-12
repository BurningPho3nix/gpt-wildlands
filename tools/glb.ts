// Fields used by both offline converters. All other JSON properties are preserved.
export interface MeshDocument {
  bufferViews: {
    byteOffset: number;
    byteLength: number;
    byteStride?: number;
  }[];
  accessors: { componentType: number; count: number }[];
  buffers: { byteLength: number }[];
  meshes: unknown[];
  nodes: { extras: { triangles: number } }[];
}
