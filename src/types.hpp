#pragma once

#include "math.hpp"

namespace vws {

struct Vertex {
    Vec3 position;
    Vec3 color;
    Vec3 normal;
};

struct WorldBox {
    Vec3 center;
    Vec3 size;
    Vec3 color;
    bool shootable = true;
};

struct Animal {
    Vec3 position;
    float yaw = 0.0f;
    float targetYaw = 0.0f;
    float scale = 1.0f;
    int kind = 0;
    float phase = 0.0f;
    float speed = 1.0f;
    float turnTimer = 0.0f;
    int body = -1;
};

struct BulletMark {
    Vec3 position;
    Vec3 normal;
    float age = 0.0f;
    int body = -1;
};

struct FlyingBullet {
    Vec3 position, velocity, previous;
    float age = 0;
};

} // namespace vws
