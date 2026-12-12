#include "physics.hpp"

namespace vws
{
namespace
{
constexpr int Solid = 1, Cargo = 2, Character = 4, Wildlife = 8;
constexpr int Obstacles = Solid | Cargo | Wildlife;
btVector3 bt(Vec3 p)
{
    return {p.x, p.y, p.z};
}
Vec3 vec(const btVector3 &p)
{
    return {float(p.x()), float(p.y()), float(p.z())};
}
btTransform at(Vec3 p)
{
    return btTransform(btQuaternion::getIdentity(), bt(p));
}
} // namespace

Physics::Physics()
{
    world.setGravity({0, -21, 0});
    world.getSolverInfo().m_numIterations = 14;
}

Physics::~Physics()
{
    release(false, {});
    for (auto &body : bodies)
        world.removeRigidBody(body.get());
}

int Physics::addBody(btCollisionShape *shape, Vec3 position, float mass, int group)
{
    btVector3 inertia(0, 0, 0);
    if (mass > 0)
        shape->calculateLocalInertia(mass, inertia);
    btRigidBody::btRigidBodyConstructionInfo info(mass, nullptr, shape, inertia);
    info.m_startWorldTransform = at(position);
    auto &body = bodies.emplace_back(std::make_unique<btRigidBody>(info));
    int id = int(bodies.size() - 1);
    body->setUserIndex(id);
    world.addRigidBody(body.get(), group, Solid | Cargo | Character | Wildlife);
    return id;
}

void Physics::addScenery(const std::vector<Vertex> &triangles)
{
    for (size_t i = 0; i + 2 < triangles.size(); i += 3)
        scenery.addTriangle(bt(triangles[i].position), bt(triangles[i + 1].position), bt(triangles[i + 2].position));
    auto &mesh = shapes.emplace_back(std::make_unique<btBvhTriangleMeshShape>(&scenery, true));
    mesh->setMargin(.008f);
    bodies[addBody(mesh.get(), {}, 0, Solid)]->setFriction(.8f);
}

int Physics::addCargo(Vec3 position, bool round)
{
    std::unique_ptr<btCollisionShape> shape;
    if (round)
        shape = std::make_unique<btSphereShape>(.52f);
    else
        shape = std::make_unique<btBoxShape>(btVector3(.57, .43, .52));
    const int id = addBody(shape.get(), position, round ? 3.5f : 12.0f, Cargo);
    shapes.push_back(std::move(shape));
    auto &body = *bodies[id];
    body.setFriction(.68f);
    body.setRollingFriction(round ? .045f : .015f);
    body.setRestitution(round ? .66f : .09f);
    body.setDamping(.035f, .075f);
    body.setCcdMotionThreshold(.22f);
    body.setCcdSweptSphereRadius(.22f);
    cargo.emplace_back(id, body.getWorldTransform());
    return id;
}

int Physics::addWildlife(Vec3 feet, float scale, int kind)
{
    auto compound = std::make_unique<btCompoundShape>();
    auto lobe = [&](Vec3 center, Vec3 radii) {
        auto hull = std::make_unique<btConvexHullShape>();
        for (int ring = 0; ring <= 6; ++ring) {
            const float latitude = Pi * (ring / 6.f - .5f);
            for (int j = 0; j < 10; ++j) {
                const float longitude = 2 * Pi * j / 10;
                hull->addPoint(bt(Vec3{radii.x * std::cos(latitude) * std::cos(longitude), radii.y * std::sin(latitude),
                                       radii.z * std::cos(latitude) * std::sin(longitude)} *
                                  scale),
                               false);
            }
        }
        hull->recalcLocalAabb();
        hull->setMargin(.012f);
        compound->addChildShape(at(center * scale), hull.get());
        shapes.push_back(std::move(hull));
    };
    if (kind == 0) {
        lobe({-.06f, .84f, 0}, {.82f, .36f, .30f});
        lobe({.98f, 1.41f, 0}, {.40f, .21f, .17f});
    } else if (kind == 1) {
        lobe({-.08f, .58f, 0}, {.78f, .42f, .38f});
        lobe({.78f, .58f, 0}, {.4f, .22f, .22f});
    } else {
        lobe({-.13f, .30f, 0}, {.39f, .25f, .22f});
        lobe({.44f, .47f, 0}, {.22f, .14f, .15f});
    }
    int id = addBody(compound.get(), feet, 0, Wildlife);
    shapes.push_back(std::move(compound));
    auto &body = *bodies[id];
    body.setCollisionFlags((body.getCollisionFlags() & ~btCollisionObject::CF_STATIC_OBJECT) |
                           btCollisionObject::CF_KINEMATIC_OBJECT);
    body.setActivationState(DISABLE_DEACTIVATION);
    return id;
}

void Physics::poseWildlife(int id, Vec3 feet, float yaw)
{
    auto t = at(feet);
    t.setRotation(btQuaternion({0, 1, 0}, yaw * DegToRad));
    bodies[id]->setWorldTransform(t);
    world.updateSingleAabb(bodies[id].get());
}

void Physics::teleport(btRigidBody &body, const btTransform &pose)
{
    body.setCenterOfMassTransform(pose);
    body.setInterpolationWorldTransform(pose);
    body.activate(true);
    world.updateSingleAabb(&body);
}

void Physics::spawnPlayer(Vec3 feet)
{
    clearInput();
    if (!player) {
        player = bodies[addBody(&standing, feet, 76, Character)].get();
        player->setAngularFactor(0);
        player->setFriction(0);
        player->setSleepingThresholds(0, 0);
    }
    low = false;
    crouchBlend = 0;
    grounded = false;
    player->setCollisionShape(&standing);
    teleport(*player, at(feet + Vec3{0, .912f, 0}));
    player->setLinearVelocity({0, 0, 0});
}

void Physics::resetCargo()
{
    release(false, {});
    for (auto &[id, pose] : cargo) {
        auto &body = *bodies[id];
        teleport(body, pose);
        body.setLinearVelocity({0, 0, 0});
        body.setAngularVelocity({0, 0, 0});
        body.clearForces();
    }
}

void Physics::clearInput()
{
    jumpBuffer = grace = slideTime = 0;
    rising = crouchWasDown = false;
    release(false, {});
}

Vec3 Physics::feet() const
{
    return vec(player->getWorldTransform().getOrigin()) - Vec3{0, low ? .575f : .91f, 0};
}
Vec3 Physics::eye() const
{
    return feet() + Vec3{0, PlayerEyeHeight + (CrouchEyeHeight - PlayerEyeHeight) * crouchBlend, 0};
}
float Physics::speed() const
{
    auto v = player->getLinearVelocity();
    return std::hypot(v.x(), v.z());
}

bool Physics::sweep(const btConvexShape &shape, Vec3 start, Vec3 end, Vec3 &normal, float &fraction, int mask) const
{
    btCollisionWorld::ClosestConvexResultCallback result(bt(start), bt(end));
    result.m_collisionFilterGroup = Character;
    result.m_collisionFilterMask = mask;
    world.convexSweepTest(&shape, at(start), at(end), result);
    if (!result.hasHit())
        return false;
    normal = vec(result.m_hitNormalWorld);
    fraction = result.m_closestHitFraction;
    return true;
}

void Physics::setStance(bool down)
{
    if (down == low)
        return;
    auto center = vec(player->getCenterOfMassPosition());
    Vec3 normal;
    float t;
    // Sweep the upper cap through the additional headroom before standing.
    if (!down && sweep(headProbe, center + Vec3{0, .215f, 0}, center + Vec3{0, .886f, 0}, normal, t, Obstacles))
        return;
    low = down;
    player->setCollisionShape(low ? &ducked : &standing);
    teleport(*player, at(center + Vec3{0, low ? -.335f : .335f, 0}));
}

void Physics::stepUp(Vec3 wish, float dt)
{
    if (wish.lengthSquared() < .01f)
        return;
    const auto &capsule = low ? ducked : standing;
    Vec3 center = vec(player->getCenterOfMassPosition());
    Vec3 ahead = wish.normalized() * std::max(.09f, speed() * dt + .04f);
    Vec3 normal;
    float t;
    if (!sweep(capsule, center, center + ahead, normal, t, Solid) || normal.y > .65f)
        return;
    const Vec3 lift{0, .34f, 0};
    if (sweep(capsule, center, center + lift, normal, t, Obstacles) ||
        sweep(capsule, center + lift, center + lift + ahead, normal, t, Obstacles))
        return;
    if (sweep(capsule, center + lift + ahead, center + ahead, normal, t, Solid) && normal.y > .64f) {
        const float rise = lift.y * (1 - t);
        if (rise > .018f)
            teleport(*player, at(center + Vec3{0, rise + .004f, 0}));
    }
}

void Physics::step(float dt, const MotionInput &input, Vec3 look)
{
    const Vec3 foot = feet();
    Vec3 groundNormal{0, 1, 0};
    float t;
    Vec3 vel = vec(player->getLinearVelocity());
    grounded = vel.y < 1.8f &&
               sweep(footProbe, foot + Vec3{0, .36f, 0}, foot + Vec3{0, .21f, 0}, groundNormal, t, Solid | Cargo) &&
               groundNormal.y > .63f;
    grace = grounded ? .095f : std::max(0.f, grace - dt);
    if (grounded && !crouchWasDown && input.crouch && speed() > 7.7f)
        slideTime = .82f;
    crouchWasDown = input.crouch;
    slideTime = input.crouch && grounded ? std::max(0.f, slideTime - dt) : 0;
    setStance(input.crouch);
    crouchBlend += ((low ? 1.f : 0.f) - crouchBlend) * (1 - std::exp(-16 * dt));

    const Vec3 wish = input.wish;
    float targetSpeed = low ? 3.1f : input.aim ? 4.f : input.sprint ? 10.4f : 6.4f;
    Vec3 planar{vel.x, 0, vel.z};
    Vec3 target = wish * targetSpeed;
    if (sliding()) {
        const Vec3 downhill{groundNormal.x, 0, groundNormal.z};
        planar += downhill * (16 * dt);
        target = planar * .76f + wish * 1.4f;
    }
    const float accel = sliding() ? 5.f : grounded ? (wish.lengthSquared() > .01f ? 43.f : 54.f) : 9.f;
    if (grounded || wish.lengthSquared() > .01f) {
        Vec3 delta = target - planar;
        planar += delta.normalized() * std::min(delta.length(), accel * dt);
    }
    vel.x = planar.x;
    vel.z = planar.z;
    if (grounded)
        stepUp(wish, dt);
    if (jumpBuffer > 0 && grace > 0 && (!low || sliding())) {
        vel.y = 7.3f;
        jumpBuffer = grace = slideTime = 0;
        grounded = false;
        rising = true;
    } else if (rising && !input.jumpHeld && vel.y > 3.5f) {
        vel.y = 3.5f;
        rising = false;
    }
    if (vel.y <= 0)
        rising = false;
    jumpBuffer = std::max(0.f, jumpBuffer - dt);
    player->setLinearVelocity(bt(vel));
    if (held) {
        const Vec3 targetPoint = eye() + look * 2.35f;
        if ((targetPoint - vec(held->getCenterOfMassPosition())).length() > 4.f)
            release(false, {});
        else
            grip->setPivotB(bt(targetPoint));
    }
    world.stepSimulation(dt, 0);
}

PhysicsHit Physics::cast(Vec3 start, Vec3 end, bool sceneryOnly) const
{
    btCollisionWorld::ClosestRayResultCallback hit(bt(start), bt(end));
    hit.m_collisionFilterGroup = Character;
    hit.m_collisionFilterMask = sceneryOnly ? Solid : Obstacles;
    world.rayTest(bt(start), bt(end), hit);
    if (!hit.hasHit())
        return {};
    return {hit.m_collisionObject->getUserIndex(), vec(hit.m_hitPointWorld), vec(hit.m_hitNormalWorld)};
}

void Physics::impact(const PhysicsHit &hit, Vec3 impulse)
{
    auto &body = *bodies.at(hit.body);
    if (body.isStaticOrKinematicObject())
        return;
    body.activate(true);
    body.applyImpulse(bt(impulse), bt(hit.point) - body.getCenterOfMassPosition());
}

bool Physics::canGrab(Vec3 eye, Vec3 look) const
{
    const auto hit = cast(eye, eye + look * 4.3f);
    return hit.body >= 0 && !bodies[hit.body]->isStaticOrKinematicObject();
}

bool Physics::interact(Vec3 eye, Vec3 look)
{
    if (held) {
        release(false, {});
        return true;
    }
    const auto hit = cast(eye, eye + look * 4.3f);
    if (hit.body < 0 || bodies[hit.body]->isStaticOrKinematicObject())
        return false;
    held = bodies[hit.body].get();
    grip = std::make_unique<btPoint2PointConstraint>(*held, bt(transformPoint(hit.body, hit.point, true)));
    grip->m_setting.m_impulseClamp = 18;
    grip->m_setting.m_tau = .18f;
    grip->setPivotB(bt(eye + look * 2.35f));
    held->setIgnoreCollisionCheck(player, true);
    held->setActivationState(DISABLE_DEACTIVATION);
    world.addConstraint(grip.get());
    return true;
}

void Physics::release(bool toss, Vec3 look)
{
    if (!held)
        return;
    world.removeConstraint(grip.get());
    grip.reset();
    held->setIgnoreCollisionCheck(player, false);
    held->forceActivationState(ACTIVE_TAG);
    if (toss)
        held->applyCentralImpulse(bt(look * 8.f) / held->getInvMass());
    held = nullptr;
}

Vec3 Physics::transformPoint(int id, Vec3 p, bool inverse) const
{
    const auto &pose = bodies.at(id)->getWorldTransform();
    return vec(inverse ? pose.invXform(bt(p)) : pose * bt(p));
}

Vec3 Physics::transformNormal(int id, Vec3 p, bool inverse) const
{
    const auto &basis = bodies.at(id)->getWorldTransform().getBasis();
    return vec(inverse ? basis.transpose() * bt(p) : basis * bt(p));
}
} // namespace vws
