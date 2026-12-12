#pragma once

#include "models.hpp"
#include "physics.hpp"

#include <SDL3/SDL.h>

#include <array>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace vws {

inline float terrainNoise(float x, float z)
{
    const float rolling = std::sin(x * 0.045f) * 1.6f + std::cos(z * 0.038f) * 1.4f;
    const float ridges = std::sin((x + z) * 0.022f) * 1.2f + std::cos((x - z) * 0.031f) * 0.9f;
    const float detail = std::sin(x * 0.13f + z * 0.07f) * 0.32f;
    const float spawnFlatten = std::exp(-(x * x + (z - 70.0f) * (z - 70.0f)) / 2200.0f);
    return (rolling + ridges + detail + 2.4f) * (1.0f - spawnFlatten * 0.75f);
}

inline float deterministic01(int value)
{
    uint32_t x = static_cast<uint32_t>(value) * 747796405u + 2891336453u;
    x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
    x = (x >> 22u) ^ x;
    return float(x & 1023u) / 1023.0f;
}

class Game {
public:
    Game()
    {
        buildWorld();
        buildStaticMeshes();
        reset();
    }

    void closePad();

    void handleEvent(const SDL_Event &event);

    void update(float deltaSeconds);

    void setRelativeMouseMode(SDL_Window *window) const
    {
        SDL_SetWindowRelativeMouseMode(window, mouseCaptured);
    }

    Mat4 viewProjection(float aspect) const
    {
        const float fov = 74.f + (31.f - 74.f) * scopeAmount + (physics.sliding() ? 3.f : 0.f);
        return Mat4::perspective(fov, aspect, 0.05f, 380.0f) *
               Mat4::lookAt(position, position + forwardVector(), {0.0f, 1.0f, 0.0f});
    }

    float reflectionClipSide() const
    {
        return position.z >= MirrorFaceZ ? -1.0f : 1.0f;
    }

    void updateWindowTitle(SDL_Window *window) const;

    Vec3 cameraPosition() const { return position; }
    float getWorldTime() const { return worldTime; }

    void buildWorldMeshes(std::vector<Vertex> &triangles, std::vector<Vertex> &lines) const
    {
        triangles.clear();
        lines.clear();
        addActors(triangles);
        if (pitch < -32.f)
            addPlayerModel(triangles, position, yaw, crouchAmount, false, false);
        addViewInstrument(triangles);
        addFlyingBullets(triangles, lines);
        addBulletMarks(triangles);
    }

    void buildReflectionMeshes(std::vector<Vertex> &triangles, std::vector<Vertex> &lines) const
    {
        triangles.clear();
        lines.clear();
        addActors(triangles);
        addPlayerModel(triangles, position, yaw, crouchAmount, true, true);
        addFlyingBullets(triangles, lines);
        addBulletMarks(triangles);
        mirrorVerticesAcrossMirror(triangles);
        mirrorVerticesAcrossMirror(lines);
    }

    const std::vector<Vertex> &landscape() const { return staticWorldTriangles; }

    void buildMirrorMeshes(std::vector<Vertex> &triangles, std::vector<Vertex> &lines) const
    {
        triangles = staticMirrorTriangles;
        lines = staticMirrorLines;
    }

    void buildMirrorMask(std::vector<Vertex> &triangles) const
    {
        triangles = staticMirrorMaskTriangles;
    }

    void buildOverlay(std::vector<Vertex> &triangles, std::vector<Vertex> &lines, float aspect) const;

  private:
    Models models;
    Physics physics;
    struct CargoModel {
        int body;
        bool round;
    };
    std::vector<CargoModel> cargo;
    SDL_Gamepad *pad = nullptr;
    double accumulator = 0;
    bool focused = true, triggerDown = false, showHelp = false;
    std::vector<Animal> initialAnimals;
    std::vector<WorldBox> worldBoxes;
    std::vector<WorldBox> stationFootprints;
    std::vector<Animal> animals;
    std::vector<FlyingBullet> flyingBullets;
    std::vector<BulletMark> bulletMarks;
    std::vector<Vertex> staticWorldTriangles;
    std::vector<Vertex> staticMirrorMaskTriangles;
    std::vector<Vertex> staticMirrorTriangles;
    std::vector<Vertex> staticMirrorLines;
    Vec3 position{0.0f, 1.7f, 74.0f};
    float yaw = -90.0f;
    float pitch = 0.0f;
    float shotFlash = 0.0f;
    float fpsTimer = 0.0f;
    float currentFps = 0.0f;
    float walkCycle = 0.0f;
    float worldTime = 0.0f;
    float crouchAmount = 0.0f;
    float scopeAmount = 0.0f;
    float fireCooldown = 0.0f;
    int totalShots = 0;
    int fpsFrames = 0;
    bool walking = false;
    bool mouseCaptured = false;
    bool scoped = false;

    void buildWorld()
    {
        auto addBox = [&](float x, float y, float z, float sx, float sy, float sz, const Vec3 &color) {
            worldBoxes.push_back({{x, y, z}, {sx, sy, sz}, color, true});
        };

        addBox(0.f, 2.2f, -28.f, 23.f, 4.4f, 15.f, {.31f, .28f, .23f});
        for (int i = 0; i < 9; ++i) {
            addBox(-14.0f + i * 3.5f, 0.35f + i * 0.45f, 48.0f - i * 4.0f, 6.0f, 0.7f + i * 0.25f, 4.0f, {0.60f, 0.52f, 0.40f});
        }
        for (int i = 0; i < 12; ++i) {
            addBox(-45.0f, 0.3f + i * 0.55f, 50.0f - i * 4.2f, 16.0f, 0.6f + i * 0.22f, 3.8f, {0.48f, 0.54f, 0.48f});
        }
        for (int i = 0; i < 10; ++i) {
            addBox(46.0f, 0.35f + i * 0.75f, 42.0f - i * 4.0f, 14.0f, 0.7f + i * 0.28f, 3.6f, {0.56f, 0.50f, 0.46f});
        }
        addBox(-118.0f, 5.0f, 0.0f, 4.0f, 10.0f, 220.0f, {0.38f, 0.36f, 0.34f});  // boundary walls — dark stone
        addBox(118.0f, 5.0f, 0.0f, 4.0f, 10.0f, 220.0f, {0.38f, 0.36f, 0.34f});
        addBox(0.0f, 5.0f, -118.0f, 220.0f, 10.0f, 4.0f, {0.38f, 0.36f, 0.34f});
        addBox(0.0f, 5.0f, 118.0f, 220.0f, 10.0f, 4.0f, {0.38f, 0.36f, 0.34f});

        auto addAnimal = [&](float x, float z, int kind, float scale, float phase, float speed) {
            const float initialYaw = phase / Pi * 180.0f;
            animals.push_back({{x, terrainHeightAt(x, z) + 0.04f, z},
                               initialYaw,
                               initialYaw,
                               scale,
                               kind,
                               phase,
                               speed,
                               0.4f + phase});
        };

        addAnimal(14.3f, 73.0f, 0, 1.02f, 0.30f, 0.55f);
        addAnimal(31.0f, 74.0f, 1, 0.92f, 2.10f, 0.45f);
        addAnimal(18.5f, 77.0f, 2, 0.56f, 4.00f, 0.75f);

        int addedAnimals = 0;
        for (int i = 0; i < 70 && addedAnimals < 18; ++i) {
            const float x = -112.0f + deterministic01(i * 71 + 13) * 224.0f;
            const float z = -108.0f + deterministic01(i * 83 + 27) * 216.0f;
            if ((std::abs(x) < 28.0f && z > 34.0f && z < 82.0f) || std::abs(z - MirrorZ) < 9.0f) {
                continue;
            }

            bool nearStructure = false;
            for (const WorldBox &box : worldBoxes) {
                if (circleOverlapsAabb(x, z, 4.8f, box.center, box.size)) {
                    nearStructure = true;
                    break;
                }
            }
            if (nearStructure) {
                continue;
            }

            const int kind = addedAnimals % 3;
            const float scale = kind == 0
                ? 0.92f + deterministic01(i * 19 + 2) * 0.22f
                : kind == 1
                    ? 0.76f + deterministic01(i * 23 + 5) * 0.22f
                    : 0.48f + deterministic01(i * 29 + 7) * 0.16f;
            addAnimal(x, z, kind, scale, deterministic01(i * 37 + 11) * Pi * 2.0f, 0.30f + deterministic01(i * 43 + 17) * 0.35f);
            ++addedAnimals;
        }
    }

    void buildStaticMeshes();

    void reset();

    Vec3 forwardVector() const
    {
        const float yawRad = yaw * DegToRad;
        const float pitchRad = pitch * DegToRad;
        return Vec3{std::cos(yawRad) * std::cos(pitchRad), std::sin(pitchRad), std::sin(yawRad) * std::cos(pitchRad)}.normalized();
    }

    Vec3 rightVector() const
    {
        return cross(forwardVector(), {0.0f, 1.0f, 0.0f}).normalized();
    }

    float currentEyeHeight() const
    {
        return PlayerEyeHeight + (CrouchEyeHeight - PlayerEyeHeight) * crouchAmount;
    }

    float terrainHeightAt(float x, float z) const
    {
        return terrainNoise(x, z);
    }

    Vec3 terrainNormalAt(float x, float z) const
    {
        const float step = 0.75f;
        const float left = terrainHeightAt(x - step, z);
        const float right = terrainHeightAt(x + step, z);
        const float back = terrainHeightAt(x, z - step);
        const float front = terrainHeightAt(x, z + step);
        return Vec3{left - right, step * 2.0f, back - front}.normalized();
    }

    static bool circleOverlapsAabb(float circleX, float circleZ, float radius, const Vec3 &center, const Vec3 &size)
    {
        const float minX = center.x - size.x * 0.5f;
        const float maxX = center.x + size.x * 0.5f;
        const float minZ = center.z - size.z * 0.5f;
        const float maxZ = center.z + size.z * 0.5f;
        const float closestX = clamp(circleX, minX, maxX);
        const float closestZ = clamp(circleZ, minZ, maxZ);
        const float dx = circleX - closestX;
        const float dz = circleZ - closestZ;
        return dx * dx + dz * dz < radius * radius;
    }

    bool animalPositionBlocked(float x, float z, float radius) const
    {
        if (std::abs(x) > WorldHalfSize - 7.0f || std::abs(z) > WorldHalfSize - 7.0f) {
            return true;
        }

        const float mirrorGround = terrainHeightAt(0.0f, MirrorZ);
        const Vec3 mirrorCenter{0.0f, mirrorGround + 4.1f, MirrorZ + 0.18f};
        const Vec3 mirrorSize{27.4f, 9.4f, 0.90f};
        if (circleOverlapsAabb(x, z, radius + 0.8f, mirrorCenter, mirrorSize)) {
            return true;
        }

        for (const auto &footprint : stationFootprints)
            if (circleOverlapsAabb(x, z, radius, footprint.center, footprint.size))
                return true;
        for (const WorldBox &box : worldBoxes) {
            if (circleOverlapsAabb(x, z, radius + 1.2f, box.center, box.size)) {
                return true;
            }
        }
        return false;
    }

    static float wrapDegrees(float degrees)
    {
        while (degrees > 180.0f) {
            degrees -= 360.0f;
        }
        while (degrees < -180.0f) {
            degrees += 360.0f;
        }
        return degrees;
    }

    static float yawForDirection(float dx, float dz)
    {
        return std::atan2(-dz, dx) / DegToRad;
    }

    void updateAnimals(float deltaSeconds);

    void releaseControls();

    void usePrimary();

    void simulate(float dt, const MotionInput &input);

    static void mirrorVerticesAcrossMirror(std::vector<Vertex> &vertices, size_t startIndex = 0)
    {
        for (size_t i = startIndex; i < vertices.size(); ++i) {
            vertices[i].position.z = MirrorFaceZ * 2.0f - vertices[i].position.z;
            vertices[i].normal.z = -vertices[i].normal.z;
        }
    }

    static void addVertex(std::vector<Vertex> &vertices, const Vec3 &position, const Vec3 &color, const Vec3 &normal = {0.0f, 1.0f, 0.0f})
    {
        vertices.push_back({position, color, normal});
    }

    static void addTriangle(std::vector<Vertex> &triangles, const Vec3 &a, const Vec3 &b, const Vec3 &c, const Vec3 &color)
    {
        const Vec3 normal = cross(b - a, c - a).normalized();
        addVertex(triangles, a, color, normal);
        addVertex(triangles, b, color, normal);
        addVertex(triangles, c, color, normal);
    }

    static void addTriangleWithNormals(std::vector<Vertex> &triangles, const Vec3 &a, const Vec3 &b, const Vec3 &c, const Vec3 &color, const Vec3 &na, const Vec3 &nb, const Vec3 &nc)
    {
        addVertex(triangles, a, color, na);
        addVertex(triangles, b, color, nb);
        addVertex(triangles, c, color, nc);
    }

    static void addTriangleSmooth(std::vector<Vertex> &triangles,
                                  const Vec3 &a, const Vec3 &b, const Vec3 &c,
                                  const Vec3 &ca, const Vec3 &cb, const Vec3 &cc,
                                  const Vec3 &na, const Vec3 &nb, const Vec3 &nc)
    {
        addVertex(triangles, a, ca, na);
        addVertex(triangles, b, cb, nb);
        addVertex(triangles, c, cc, nc);
    }

    static void addLine(std::vector<Vertex> &lines, const Vec3 &a, const Vec3 &b, const Vec3 &color)
    {
        addVertex(lines, a, color, {0.0f, 0.0f, 0.0f});
        addVertex(lines, b, color, {0.0f, 0.0f, 0.0f});
    }

    static void addLine2D(std::vector<Vertex> &lines, const Vec3 &a, const Vec3 &b, const Vec3 &color)
    {
        addLine(lines, {a.x, a.y, 0.0f}, {b.x, b.y, 0.0f}, color);
    }

    static void addDisc2D(std::vector<Vertex> &triangles, const Vec3 &center, float radius, float aspect, const Vec3 &color, int segments)
    {
        for (int i = 0; i < segments; ++i) {
            const float a0 = float(i) / float(segments) * Pi * 2.0f;
            const float a1 = float(i + 1) / float(segments) * Pi * 2.0f;
            addVertex(triangles, center, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, {center.x + std::cos(a0) * radius / aspect, center.y + std::sin(a0) * radius, 0.0f}, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, {center.x + std::cos(a1) * radius / aspect, center.y + std::sin(a1) * radius, 0.0f}, color, {0.0f, 0.0f, 0.0f});
        }
    }

    static void addAnnulus2D(std::vector<Vertex> &triangles, float radius, float thickness, float aspect, const Vec3 &color, int segments)
    {
        const float inner = std::max(0.0f, radius - thickness);
        const float outer = radius + thickness;
        for (int i = 0; i < segments; ++i) {
            const float a0 = float(i) / float(segments) * Pi * 2.0f;
            const float a1 = float(i + 1) / float(segments) * Pi * 2.0f;
            const Vec3 i0{std::cos(a0) * inner / aspect, std::sin(a0) * inner, 0.0f};
            const Vec3 o0{std::cos(a0) * outer / aspect, std::sin(a0) * outer, 0.0f};
            const Vec3 i1{std::cos(a1) * inner / aspect, std::sin(a1) * inner, 0.0f};
            const Vec3 o1{std::cos(a1) * outer / aspect, std::sin(a1) * outer, 0.0f};
            addVertex(triangles, i0, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, o0, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, o1, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, i0, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, o1, color, {0.0f, 0.0f, 0.0f});
            addVertex(triangles, i1, color, {0.0f, 0.0f, 0.0f});
        }
    }

    static void addBox(std::vector<Vertex> &triangles, const Vec3 &center, const Vec3 &size, const Vec3 &color)
    {
        // A compact bevelled-box mesh. Collision remains the original AABB, while
        // the visible mesh gets broad planar faces, curved edges and rounded corners.
        const Vec3 half = size * 0.5f;
        const float radius = std::max(0.015f, std::min({half.x, half.y, half.z}) * 0.34f);
        const Vec3 inner{
            std::max(0.0f, half.x - radius),
            std::max(0.0f, half.y - radius),
            std::max(0.0f, half.z - radius),
        };

        auto roundedPoint = [&](const Vec3 &cubePoint) {
            const Vec3 nearest{
                clamp(cubePoint.x, -inner.x, inner.x),
                clamp(cubePoint.y, -inner.y, inner.y),
                clamp(cubePoint.z, -inner.z, inner.z),
            };
            Vec3 outward = cubePoint - nearest;
            if (outward.lengthSquared() < 0.000001f) {
                outward = {0.0f, 1.0f, 0.0f};
            }
            const Vec3 normal = outward.normalized();
            return std::pair<Vec3, Vec3>{center + nearest + normal * radius, normal};
        };

        constexpr int bevelSegments = 3;
        auto face = [&](int axis, float sign, bool reverse) {
            for (int row = 0; row < bevelSegments; ++row) {
                for (int col = 0; col < bevelSegments; ++col) {
                    const float u0 = -1.0f + 2.0f * float(col) / float(bevelSegments);
                    const float u1 = -1.0f + 2.0f * float(col + 1) / float(bevelSegments);
                    const float v0 = -1.0f + 2.0f * float(row) / float(bevelSegments);
                    const float v1 = -1.0f + 2.0f * float(row + 1) / float(bevelSegments);
                    auto cube = [&](float u, float v) {
                        if (axis == 0) return Vec3{sign * half.x, v * half.y, u * half.z};
                        if (axis == 1) return Vec3{u * half.x, sign * half.y, v * half.z};
                        return Vec3{u * half.x, v * half.y, sign * half.z};
                    };
                    auto p0 = roundedPoint(cube(u0, v0));
                    auto p1 = roundedPoint(cube(u1, v0));
                    auto p2 = roundedPoint(cube(u1, v1));
                    auto p3 = roundedPoint(cube(u0, v1));
                    if (reverse) {
                        std::swap(p1, p3);
                    }
                    addTriangleWithNormals(triangles, p0.first, p1.first, p2.first, color, p0.second, p1.second, p2.second);
                    addTriangleWithNormals(triangles, p0.first, p2.first, p3.first, color, p0.second, p2.second, p3.second);
                }
            }
        };
        face(0, 1.0f, true);
        face(0, -1.0f, false);
        face(1, 1.0f, false);
        face(1, -1.0f, true);
        face(2, 1.0f, false);
        face(2, -1.0f, true);
    }

    static Vec3 rotateY(const Vec3 &v, float degrees)
    {
        const float r = degrees * DegToRad;
        const float c = std::cos(r);
        const float s = std::sin(r);
        return {v.x * c + v.z * s, v.y, -v.x * s + v.z * c};
    }

    static void addSegmentBox(std::vector<Vertex> &triangles, const Vec3 &start, const Vec3 &end, float thickness, const Vec3 &color)
    {
        const Vec3 delta = end - start;
        const float length = delta.length();
        if (length < 0.001f) {
            return;
        }
        const Vec3 forward = delta / length;
        const Vec3 reference = std::abs(forward.y) > 0.92f ? Vec3{1.0f, 0.0f, 0.0f} : Vec3{0.0f, 1.0f, 0.0f};
        const Vec3 right = cross(reference, forward).normalized();
        const Vec3 up = cross(forward, right).normalized();
        const float halfThickness = thickness * 0.5f;
        // Smooth octagonal limb/branch with softly capped ends.
        constexpr int sides = 10;
        for (int i = 0; i < sides; ++i) {
            const float a0 = float(i) / float(sides) * Pi * 2.0f;
            const float a1 = float(i + 1) / float(sides) * Pi * 2.0f;
            const Vec3 n0 = right * std::cos(a0) + up * std::sin(a0);
            const Vec3 n1 = right * std::cos(a1) + up * std::sin(a1);
            const Vec3 s0 = start + n0 * halfThickness;
            const Vec3 s1 = start + n1 * halfThickness;
            const Vec3 e0 = end + n0 * halfThickness;
            const Vec3 e1 = end + n1 * halfThickness;
            addTriangleWithNormals(triangles, s0, e0, e1, color, n0, n0, n1);
            addTriangleWithNormals(triangles, s0, e1, s1, color, n0, n1, n1);
            addTriangleWithNormals(triangles, start - forward * halfThickness * 0.28f, s1, s0, color, -forward, -forward, -forward);
            addTriangleWithNormals(triangles, end + forward * halfThickness * 0.28f, e0, e1, color, forward, forward, forward);
        }
    }

    static void addEllipsoid(std::vector<Vertex> &triangles, const Vec3 &center, const Vec3 &size, const Vec3 &color, float yawDegrees = 0.0f, int rings = 5, int sides = 10)
    {
        const Vec3 radius = size * 0.5f;
        auto sample = [&](float latitude, float longitude) {
            const Vec3 unit{
                std::cos(latitude) * std::cos(longitude),
                std::sin(latitude),
                std::cos(latitude) * std::sin(longitude),
            };
            Vec3 local{unit.x * radius.x, unit.y * radius.y, unit.z * radius.z};
            Vec3 normal{
                unit.x / std::max(radius.x, 0.001f),
                unit.y / std::max(radius.y, 0.001f),
                unit.z / std::max(radius.z, 0.001f),
            };
            normal = normal.normalized();
            return std::pair<Vec3, Vec3>{center + rotateY(local, yawDegrees), rotateY(normal, yawDegrees)};
        };
        for (int ring = 0; ring < rings; ++ring) {
            const float lat0 = -Pi * 0.5f + Pi * float(ring) / float(rings);
            const float lat1 = -Pi * 0.5f + Pi * float(ring + 1) / float(rings);
            for (int side = 0; side < sides; ++side) {
                const float lon0 = Pi * 2.0f * float(side) / float(sides);
                const float lon1 = Pi * 2.0f * float(side + 1) / float(sides);
                const auto p0 = sample(lat0, lon0);
                const auto p1 = sample(lat0, lon1);
                const auto p2 = sample(lat1, lon1);
                const auto p3 = sample(lat1, lon0);
                addTriangleWithNormals(triangles, p0.first, p2.first, p1.first, color, p0.second, p2.second, p1.second);
                addTriangleWithNormals(triangles, p0.first, p3.first, p2.first, color, p0.second, p3.second, p2.second);
            }
        }
    }

    void addGround(std::vector<Vertex> &triangles) const
    {
        constexpr int cells = 100;
        const float step = (WorldHalfSize * 2.0f) / float(cells);
        for (int z = 0; z < cells; ++z) {
            for (int x = 0; x < cells; ++x) {
                const float x0 = -WorldHalfSize + x * step;
                const float x1 = x0 + step;
                const float z0 = -WorldHalfSize + z * step;
                const float z1 = z0 + step;
                const Vec3 a{x0, terrainHeightAt(x0, z0), z0};
                const Vec3 b{x1, terrainHeightAt(x1, z0), z0};
                const Vec3 c{x1, terrainHeightAt(x1, z1), z1};
                const Vec3 d{x0, terrainHeightAt(x0, z1), z1};
                // Per-vertex terrain normals for smooth shading
                const Vec3 na = terrainNormalAt(x0, z0);
                const Vec3 nb = terrainNormalAt(x1, z0);
                const Vec3 nc = terrainNormalAt(x1, z1);
                const Vec3 nd = terrainNormalAt(x0, z1);
                auto terrainColor = [](const Vec3 &p) {
                    const float lush = clamp((p.y + 1.5f) / 7.5f, 0.0f, 1.0f);
                    const float broad = std::sin(p.x * 0.045f) * std::cos(p.z * 0.052f);
                    const float fine = std::sin(p.x * 0.19f + p.z * 0.14f) * 0.5f;
                    const float shade = 0.91f + broad * 0.055f + fine * 0.025f;
                    Vec3 grass{(.16f + lush * .08f) * shade, (.25f + lush * .14f) * shade,
                               (.10f + lush * .05f) * shade};
                    return grass + (Vec3{.40f, .29f, .16f} - grass) * trail(p.x, p.z);
                };
                const Vec3 ca = terrainColor(a);
                const Vec3 cb = terrainColor(b);
                const Vec3 cc = terrainColor(c);
                const Vec3 cd = terrainColor(d);
                addTriangleSmooth(triangles, a, b, c, ca, cb, cc, na, nb, nc);
                addTriangleSmooth(triangles, a, c, d, ca, cc, cd, na, nc, nd);
            }
        }
    }

    void addActors(std::vector<Vertex> &triangles) const;

    void addNature(std::vector<Vertex> &out) const;

    void addGroundCover(std::vector<Vertex> &out) const;

    static float trail(float x, float z)
    {
        float center = 15 + 4 * std::sin((z - 65) * .075f);
        return clamp(1.f - (std::abs(x - center) - 1.6f) / 3.f, 0, 1);
    }

    void addHorizon(std::vector<Vertex> &out) const;

    void addWorldGeometry(std::vector<Vertex> &triangles) const
    {
        for (const WorldBox &box : worldBoxes) {
            addBox(triangles, box.center, box.size, box.color);
        }
    }

    void addPlayerModel(std::vector<Vertex> &triangles, const Vec3 &pos, float yawDegrees, float crouch,
                        bool includeHead, bool includeWeapon) const
    {
        const float stride = walking ? std::sin(walkCycle) : 0.0f;
        const float counterStride = walking ? std::sin(walkCycle + Pi) : 0.0f;
        const float footLift = walking ? std::abs(std::sin(walkCycle)) * 0.06f : 0.0f;
        const float bodyBob = walking ? std::abs(std::sin(walkCycle * 2.0f)) * 0.035f : 0.0f;
        const float hipDrop = crouch * 0.26f;
        const float torsoDrop = crouch * 0.42f;
        const float headDrop = crouch * 0.52f;
        const float kneeForward = crouch * 0.28f;
        const float modelYaw = -(yawDegrees + 90.0f);

        auto tx = [&](Vec3 local) {
            local = rotateY(local, modelYaw);
            return local + Vec3{pos.x, pos.y - currentEyeHeight() + bodyBob, pos.z};
        };
        auto box = [&](const Vec3 &local, const Vec3 &size, const Vec3 &color) {
            addEllipsoid(triangles, tx(local), size, color, modelYaw, 6, 12);
        };
        auto segment = [&](const Vec3 &a, const Vec3 &b, float thickness, const Vec3 &color) {
            addSegmentBox(triangles, tx(a), tx(b), thickness, color);
        };
        auto blend = [](const Vec3 &a, const Vec3 &b, float amount) {
            return a + (b - a) * amount;
        };

        const Vec3 suitDark{0.055f, 0.068f, 0.078f};
        const Vec3 suitMid{0.11f, 0.14f, 0.15f};
        const Vec3 suitLight{0.17f, 0.21f, 0.21f};
        const Vec3 armor{0.24f, 0.28f, 0.27f};
        const Vec3 skin{0.55f, 0.39f, 0.29f};
        const Vec3 black{0.035f, 0.040f, 0.050f};

        models.append(triangles, "jacket", tx({0, 1.18f - torsoDrop, -.18f}), 1, modelYaw);
        box({0.0f, .89f - hipDrop, -.14f}, {.54f, .34f, .30f}, suitMid);

        const float aimLift = scopeAmount * scopeAmount * (3.0f - scopeAmount * 2.0f);

        const Vec3 leftHip{-0.22f, 0.66f - hipDrop, -0.10f};
        const Vec3 rightHip{0.22f, 0.66f - hipDrop, -0.10f};
        const Vec3 leftKnee{-0.21f, 0.38f + footLift * 0.4f - crouch * 0.08f, -0.12f + stride * 0.10f - kneeForward};
        const Vec3 rightKnee{0.21f, 0.38f + footLift * 0.4f - crouch * 0.08f, -0.12f + counterStride * 0.10f - kneeForward};
        const Vec3 leftAnkle{-0.21f, 0.16f + footLift, -0.18f + stride * 0.18f};
        const Vec3 rightAnkle{0.21f, 0.16f + footLift, -0.18f + counterStride * 0.18f};
        segment(leftHip, leftKnee, 0.19f, suitDark);
        segment(leftKnee, leftAnkle, 0.17f, suitDark);
        segment(rightHip, rightKnee, 0.19f, suitDark);
        segment(rightKnee, rightAnkle, 0.17f, suitDark);
        box(leftKnee, {0.23f, 0.18f, 0.22f}, armor);
        box(rightKnee, {0.23f, 0.18f, 0.22f}, armor);
        box({-0.21f, 0.06f + footLift, -0.30f + stride * 0.20f}, {0.34f, 0.16f, 0.54f}, black);
        box({0.21f, 0.06f + footLift, -0.30f + counterStride * 0.20f}, {0.34f, 0.16f, 0.54f}, black);

        const Vec3 leftShoulder{-0.46f, 1.38f - torsoDrop, -0.24f};
        const Vec3 rightShoulder{0.46f, 1.38f - torsoDrop, -0.24f};
        const Vec3 leftElbow = blend({-0.47f, 1.10f - torsoDrop * 0.80f, -0.58f},
                                     {-0.43f, 1.31f - headDrop * 0.55f, -0.48f},
                                     aimLift);
        const Vec3 rightElbow = blend({0.46f, 1.04f - torsoDrop * 0.80f, -0.42f},
                                      {0.43f, 1.27f - headDrop * 0.55f, -0.40f},
                                      aimLift);
        const Vec3 leftHand = blend({-0.18f, 0.88f - torsoDrop * 0.62f, -1.05f},
                                    {-0.16f, 1.38f - headDrop * 0.62f, -0.60f},
                                    aimLift);
        const Vec3 rightHand = blend({0.15f, 0.76f - torsoDrop * 0.62f, -0.60f},
                                     {0.16f, 1.34f - headDrop * 0.62f, -0.34f},
                                     aimLift);
        segment(leftShoulder, leftElbow, 0.17f, suitLight);
        segment(leftElbow, leftHand, 0.15f, suitMid);
        segment(rightShoulder, rightElbow, 0.17f, suitLight);
        segment(rightElbow, rightHand, 0.15f, suitMid);
        box(leftShoulder, {0.24f, 0.22f, 0.24f}, suitLight);
        box(rightShoulder, {0.24f, 0.22f, 0.24f}, suitLight);
        box(leftHand, {0.18f, 0.15f, 0.20f}, skin);
        box(rightHand, {0.18f, 0.15f, 0.20f}, skin);

        if (includeHead) {
            models.append(triangles, "helmet", tx({0, 1.69f - headDrop, -.18f}), 1, modelYaw);
        }

        if (includeWeapon) {
            models.append(triangles, "caster", tx({.08f, 1.02f - torsoDrop * .6f, -.72f}), 1, modelYaw);
        }
    }

    void addViewInstrument(std::vector<Vertex> &triangles) const;

    void addMirror(std::vector<Vertex> &triangles, std::vector<Vertex> &lines) const
    {
        const float mirrorGround = terrainHeightAt(0.0f, MirrorZ);
        const float mirrorWidth = 26.0f;
        const float mirrorHeight = 8.2f;
        const float y0 = mirrorGround + 0.55f;
        const float y1 = mirrorGround + mirrorHeight;
        const float faceZ = MirrorFaceZ;
        const Vec3 frame{0.05f, 0.06f, 0.08f};

        addBox(triangles, {0.0f, y0 - 0.28f, MirrorZ + 0.18f}, {mirrorWidth + 1.2f, 0.56f, 0.48f}, frame);
        addBox(triangles, {0.0f, y1 + 0.28f, MirrorZ + 0.18f}, {mirrorWidth + 1.2f, 0.56f, 0.48f}, frame);
        addBox(triangles, {-mirrorWidth * 0.5f - 0.28f, (y0 + y1) * 0.5f, MirrorZ + 0.18f}, {0.56f, mirrorHeight + 0.56f, 0.48f}, frame);
        addBox(triangles, {mirrorWidth * 0.5f + 0.28f, (y0 + y1) * 0.5f, MirrorZ + 0.18f}, {0.56f, mirrorHeight + 0.56f, 0.48f}, frame);

        addLine(lines, {-mirrorWidth * 0.5f, y0, faceZ + 0.02f}, {mirrorWidth * 0.5f, y0, faceZ + 0.02f}, {0.92f, 0.98f, 1.0f});
        addLine(lines, {mirrorWidth * 0.5f, y0, faceZ + 0.02f}, {mirrorWidth * 0.5f, y1, faceZ + 0.02f}, {0.92f, 0.98f, 1.0f});
        addLine(lines, {mirrorWidth * 0.5f, y1, faceZ + 0.02f}, {-mirrorWidth * 0.5f, y1, faceZ + 0.02f}, {0.92f, 0.98f, 1.0f});
        addLine(lines, {-mirrorWidth * 0.5f, y1, faceZ + 0.02f}, {-mirrorWidth * 0.5f, y0, faceZ + 0.02f}, {0.92f, 0.98f, 1.0f});
    }

    void addFlyingBullets(std::vector<Vertex> &triangles, std::vector<Vertex> &lines) const
    {
        for (const auto &bolt : flyingBullets) {
            addLine(lines, bolt.previous, bolt.position, {1.f, .6f, .19f});
            addEllipsoid(triangles, bolt.position, {.08f, .08f, .08f}, {1.f, .8f, .24f}, 0, 3, 6);
        }
    }

    static void addDecalDisc(std::vector<Vertex> &triangles, const Vec3 &position, const Vec3 &normal, float radius, const Vec3 &color, int segments = 18)
    {
        Vec3 tangent = cross(normal, {0.0f, 1.0f, 0.0f});
        if (tangent.lengthSquared() < 0.01f) {
            tangent = cross(normal, {1.0f, 0.0f, 0.0f});
        }
        tangent = tangent.normalized();
        const Vec3 bitangent = cross(normal, tangent).normalized();
        const Vec3 p = position + normal * 0.018f;
        for (int i = 0; i < segments; ++i) {
            const float a0 = float(i) / float(segments) * Pi * 2.0f;
            const float a1 = float(i + 1) / float(segments) * Pi * 2.0f;
            const float irregular0 = radius * (0.88f + 0.12f * std::sin(float(i) * 5.73f));
            const float irregular1 = radius * (0.88f + 0.12f * std::sin(float(i + 1) * 5.73f));
            const Vec3 edge0 = p + tangent * (std::cos(a0) * irregular0) + bitangent * (std::sin(a0) * irregular0);
            const Vec3 edge1 = p + tangent * (std::cos(a1) * irregular1) + bitangent * (std::sin(a1) * irregular1);
            addVertex(triangles, p, color, normal);
            addVertex(triangles, edge0, color * 0.62f, normal);
            addVertex(triangles, edge1, color * 0.62f, normal);
        }
    }

    void addBulletMarks(std::vector<Vertex> &triangles) const
    {
        for (const BulletMark &mark : bulletMarks) {
            const float glow = clamp(1.0f - mark.age * 2.2f, 0.0f, 1.0f);
            Vec3 position = physics.transformPoint(mark.body, mark.position);
            Vec3 normal = physics.transformNormal(mark.body, mark.normal);
            const Vec3 hotCore{0.10f + glow * 0.78f, 0.028f + glow * 0.16f, 0.012f};
            addDecalDisc(triangles, position, normal, 0.115f, {0.055f, 0.045f, 0.035f}, 20);
            addDecalDisc(triangles, position + normal * 0.006f, normal, 0.052f, hotCore, 16);
        }
    }
};

} // namespace vws
