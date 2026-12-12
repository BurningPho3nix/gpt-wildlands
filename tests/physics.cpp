#include "physics.hpp"
#include "models.hpp"

#include <iostream>
#include <stdexcept>
using namespace vws;

namespace
{
constexpr float dt = 1.f / 120;
void check(bool ok, const char *message)
{
    if (!ok)
        throw std::runtime_error(message);
}
void advance(Physics &world, int ticks, MotionInput input = {})
{
    for (int i = 0; i < ticks; ++i)
        world.step(dt, input, {0, 0, -1});
}
void quad(std::vector<Vertex> &mesh, Vec3 a, Vec3 b, Vec3 c, Vec3 d)
{
    for (Vec3 p : {a, b, c, a, c, d})
        mesh.push_back({p, {}, {}});
}
std::vector<Vertex> floor()
{
    std::vector<Vertex> mesh;
    quad(mesh, {-40, 0, -40}, {-40, 0, 40}, {40, 0, 40}, {40, 0, -40});
    return mesh;
}
void locomotion()
{
    Physics p;
    auto mesh = floor();
    quad(mesh, {-5, 0, -6}, {5, 0, -6}, {5, 5, -6}, {-5, 5, -6});
    quad(mesh, {5, 1.35f, 3}, {5, 1.35f, -3}, {10, 1.35f, -3}, {10, 1.35f, 3});
    p.addScenery(mesh);
    p.spawnPlayer({});
    advance(p, 90);
    check(p.onGround() && std::abs(p.feet().y) < .04f, "capsule settles on the terrain");
    MotionInput run{{0, 0, -1}, true};
    advance(p, 32, run);
    check(p.speed() > 8, "sprint accelerates");
    run.crouch = true;
    advance(p, 1, run);
    check(p.sliding(), "sprint transitions into a slide");
    advance(p, 130, run);
    check(p.feet().z > -6 && p.feet().z < -5.5f && p.feet().y < .1f, "solid wall stops sliding");
    p.spawnPlayer({0, 0, 2});
    advance(p, 15);
    p.queueJump();
    MotionInput jump;
    jump.jumpHeld = true;
    advance(p, 35, jump);
    float apex = p.feet().y;
    check(apex > 1 && !p.onGround(), "held jump gains height");
    advance(p, 110);
    p.queueJump();
    advance(p, 35);
    check(p.feet().y < apex - .5f, "released jump cuts ascent");

    p.spawnPlayer({3, 0, 0});
    advance(p, 30);
    MotionInput duck{{1, 0, 0}, false, true};
    advance(p, 160, duck);
    check(p.feet().x > 6 && p.feet().x < 9, "crouch passes under the overhang");
    advance(p, 45);
    check(p.crouch() > .98f, "overhang blocks standing");
    advance(p, 170, {{1, 0, 0}});
    check(p.crouch() < .02f, "player stands on leaving overhang");
}
void stationStairs()
{
    Models models;
    auto mesh = floor();
    models.append(mesh, "lookout", {});
    Physics p;
    p.addScenery(mesh);
    p.spawnPlayer({0, 0, 10.1f});
    advance(p, 30);
    advance(p, 245, {{0, 0, -1}});
    check(p.feet().y > 4.2f && p.feet().z < 2.4f, "player climbs the authored lookout staircase");
}
void cargoContacts()
{
    Physics p;
    p.addScenery(floor());
    p.spawnPlayer({0, 0, 3});
    int crate = p.addCargo({0, .45f, 0}, false);
    int ball = p.addCargo({0, 1.8f, 0}, true);
    advance(p, 210);
    check(std::abs(p.transformPoint(crate, {}).y - .43f) < .06f, "case settles");
    Vec3 location = p.transformPoint(ball, {});
    check(location.y > 1.3f && location.y < 1.48f, "sphere rests on case");
    Vec3 look = (location - p.eye()).normalized();
    check(p.interact(p.eye(), look) && p.holding(), "grab the visible cargo");
    advance(p, 24);
    p.release(true, {1, 0, 0});
    advance(p, 34);
    check(!p.holding() && p.transformPoint(ball, {}).x > 1, "throw transfers velocity");
    auto hit = p.cast({0, .65f, 2}, {0, .65f, -2});
    check(hit.body == crate, "swept segment hits the case");
    p.impact(hit, {0, 0, -18});
    advance(p, 15);
    check(p.transformPoint(crate, {}).z < -.05f, "impulse moves cargo");
    p.resetCargo();
    check((p.transformPoint(ball, {}) - Vec3{0, 1.8f, 0}).length() < .001f, "reset restores cargo");
}
} // namespace
int main()
{
    try {
        locomotion();
        stationStairs();
        cargoContacts();
    } catch (const std::exception &e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
