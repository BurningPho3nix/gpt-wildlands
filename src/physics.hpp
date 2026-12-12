#pragma once
#include "types.hpp"

#include <btBulletDynamicsCommon.h>
#include <memory>
#include <vector>

namespace vws
{

struct MotionInput {
    Vec3 wish;
    bool sprint = false, crouch = false, aim = false, jumpHeld = false;
};

struct PhysicsHit {
    int body = -1;
    Vec3 point, normal;
};

class Physics
{
  public:
    Physics();
    ~Physics();
    void addScenery(const std::vector<Vertex> &triangles);
    int addCargo(Vec3 position, bool round);
    int addWildlife(Vec3 feet, float scale, int kind);
    void poseWildlife(int id, Vec3 feet, float yaw);
    void spawnPlayer(Vec3 feet);
    void resetCargo();
    void step(float dt, const MotionInput &input, Vec3 look);
    void queueJump() { jumpBuffer = .14f; }
    void clearInput();
    bool canGrab(Vec3 eye, Vec3 look) const;
    bool interact(Vec3 eye, Vec3 look);
    void release(bool toss, Vec3 look);
    PhysicsHit cast(Vec3 start, Vec3 end, bool sceneryOnly = false) const;
    void impact(const PhysicsHit &hit, Vec3 impulse);
    Vec3 transformPoint(int id, Vec3 p, bool inverse = false) const;
    Vec3 transformNormal(int id, Vec3 p, bool inverse = false) const;
    Vec3 eye() const;
    Vec3 feet() const;
    float speed() const;
    bool onGround() const { return grounded; }
    bool sliding() const { return slideTime > 0; }
    bool holding() const { return held != nullptr; }
    float crouch() const { return crouchBlend; }

  private:
    btDefaultCollisionConfiguration config;
    btCollisionDispatcher dispatcher{&config};
    btDbvtBroadphase broadphase;
    btSequentialImpulseConstraintSolver solver;
    btDiscreteDynamicsWorld world{&dispatcher, &broadphase, &solver, &config};
    btTriangleMesh scenery;
    std::vector<std::unique_ptr<btCollisionShape>> shapes;
    std::vector<std::unique_ptr<btRigidBody>> bodies;
    std::vector<std::pair<int, btTransform>> cargo;
    btRigidBody *player = nullptr;
    btRigidBody *held = nullptr;
    std::unique_ptr<btPoint2PointConstraint> grip;
    btCapsuleShape standing{.36f, 1.10f}, ducked{.36f, .43f};
    btSphereShape footProbe{.30f}, headProbe{.36f};
    bool grounded = false, low = false, crouchWasDown = false, rising = false;
    float jumpBuffer = 0, grace = 0, slideTime = 0, crouchBlend = 0;
    int addBody(btCollisionShape *shape, Vec3 position, float mass, int group);
    void teleport(btRigidBody &body, const btTransform &pose);
    bool sweep(const btConvexShape &shape, Vec3 start, Vec3 end, Vec3 &normal, float &fraction, int mask) const;
    void setStance(bool down);
    void stepUp(Vec3 wish, float dt);
};
} // namespace vws
