#include "game.hpp"
#include "control_hint.hpp"

namespace vws
{

void Game::closePad()
{
    if (pad)
        SDL_CloseGamepad(pad);
    pad = nullptr;
}

void Game::handleEvent(const SDL_Event &event)
{
    if (event.type == SDL_EVENT_GAMEPAD_ADDED && !pad)
        pad = SDL_OpenGamepad(event.gdevice.which);
    if (event.type == SDL_EVENT_GAMEPAD_REMOVED && pad && SDL_GetGamepadID(pad) == event.gdevice.which) {
        closePad();
        triggerDown = false;
    }
    if (event.type == SDL_EVENT_WINDOW_FOCUS_GAINED)
        focused = true;
    if (event.type == SDL_EVENT_WINDOW_FOCUS_LOST) {
        focused = false;
        releaseControls();
    }
    if (!focused)
        return;
    if (event.type == SDL_EVENT_MOUSE_MOTION && mouseCaptured) {
        const float sensitivity = .115f * (1.f - scopeAmount * .58f);
        yaw = wrapDegrees(yaw + event.motion.xrel * sensitivity);
        pitch = clamp(pitch - event.motion.yrel * sensitivity, -85.f, 85.f);
    } else if (event.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
        if (event.button.button != SDL_BUTTON_LEFT && event.button.button != SDL_BUTTON_RIGHT)
            return;
        if (!mouseCaptured) {
            mouseCaptured = true;
            return;
        }
        if (event.button.button == SDL_BUTTON_LEFT)
            usePrimary();
        if (event.button.button == SDL_BUTTON_RIGHT)
            scoped = true;
    } else if (event.type == SDL_EVENT_MOUSE_BUTTON_UP && event.button.button == SDL_BUTTON_RIGHT) {
        scoped = false;
    } else if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) {
        switch (event.key.scancode) {
        case SDL_SCANCODE_F1:
            showHelp = !showHelp;
            break;
        case SDL_SCANCODE_SPACE:
            physics.queueJump();
            break;
        case SDL_SCANCODE_E:
            physics.interact(position, forwardVector());
            break;
        case SDL_SCANCODE_R:
            reset();
            break;
        case SDL_SCANCODE_ESCAPE:
            releaseControls();
            break;
        default:
            break;
        }
    } else if (event.type == SDL_EVENT_GAMEPAD_BUTTON_DOWN && pad && event.gbutton.which == SDL_GetGamepadID(pad)) {
        if (event.gbutton.button == SDL_GAMEPAD_BUTTON_START)
            showHelp = !showHelp;
        if (event.gbutton.button == SDL_GAMEPAD_BUTTON_SOUTH)
            physics.queueJump();
        if (event.gbutton.button == SDL_GAMEPAD_BUTTON_WEST)
            physics.interact(position, forwardVector());
        if (event.gbutton.button == SDL_GAMEPAD_BUTTON_BACK)
            reset();
    }
}

void Game::update(float deltaSeconds)
{
    const bool *keys = SDL_GetKeyboardState(nullptr);
    auto key = [&](SDL_Scancode k) { return focused && keys[k]; };
    auto button = [&](SDL_GamepadButton b) { return focused && pad && SDL_GetGamepadButton(pad, b); };
    auto axis = [&](SDL_GamepadAxis a) { return focused && pad ? SDL_GetGamepadAxis(pad, a) / 32767.f : 0.f; };
    auto stick = [&](SDL_GamepadAxis x, SDL_GamepadAxis y) {
        Vec3 v{axis(x), 0, axis(y)};
        return v.normalized() * clamp((v.length() - .16f) / .84f, 0, 1);
    };
    Vec3 move = stick(SDL_GAMEPAD_AXIS_LEFTX, SDL_GAMEPAD_AXIS_LEFTY);
    move.x += key(SDL_SCANCODE_D) - key(SDL_SCANCODE_A);
    move.z += key(SDL_SCANCODE_S) - key(SDL_SCANCODE_W);
    if (move.lengthSquared() > 1)
        move = move.normalized();
    Vec3 look = stick(SDL_GAMEPAD_AXIS_RIGHTX, SDL_GAMEPAD_AXIS_RIGHTY);
    const bool aiming = scoped || axis(SDL_GAMEPAD_AXIS_LEFT_TRIGGER) > .32f;
    const bool trigger = axis(SDL_GAMEPAD_AXIS_RIGHT_TRIGGER) > .38f;
    if (trigger && !triggerDown)
        usePrimary();
    triggerDown = trigger;
    const float elapsed = clamp(deltaSeconds, 0, .125f);
    yaw = wrapDegrees(yaw + look.x * 175.f * elapsed * (1 - scopeAmount * .63f));
    pitch = clamp(pitch - look.z * 125.f * elapsed * (1 - scopeAmount * .63f), -85, 85);
    const Vec3 right = rightVector();
    const Vec3 forward = cross({0, 1, 0}, right);
    MotionInput input{right * move.x - forward * move.z,
                      key(SDL_SCANCODE_LSHIFT) || key(SDL_SCANCODE_RSHIFT) || button(SDL_GAMEPAD_BUTTON_LEFT_STICK),
                      key(SDL_SCANCODE_C) || key(SDL_SCANCODE_LCTRL) || key(SDL_SCANCODE_RCTRL) ||
                          button(SDL_GAMEPAD_BUTTON_EAST),
                      aiming, key(SDL_SCANCODE_SPACE) || button(SDL_GAMEPAD_BUTTON_SOUTH)};
    accumulator += elapsed;
    constexpr double tick = 1.0 / 120.0;
    while (accumulator >= tick) {
        simulate(float(tick), input);
        accumulator -= tick;
    }
    fpsTimer += deltaSeconds;
    ++fpsFrames;
    if (fpsTimer >= .35f) {
        currentFps = fpsFrames / fpsTimer;
        fpsTimer = 0;
        fpsFrames = 0;
    }
}

void Game::updateWindowTitle(SDL_Window *window) const
{
    const std::string title = "Wildlands Field Station | FPS " + std::to_string(int(currentFps)) + " | Pos " +
                              std::to_string(int(position.x)) + ", " + std::to_string(int(position.y)) + ", " +
                              std::to_string(int(position.z)) + " | Shots " + std::to_string(totalShots) + " | Hits " +
                              std::to_string(bulletMarks.size()) +
                              (physics.holding()   ? " | Carrying"
                               : physics.sliding() ? " | Sliding"
                                                   : "");
    SDL_SetWindowTitle(window, title.c_str());
}

void Game::buildOverlay(std::vector<Vertex> &triangles, std::vector<Vertex> &lines, float aspect) const
{
    triangles.clear();
    lines.clear();

    if (showHelp) {
        controlHint(triangles, pad ? "LEFT STICK MOVE   RIGHT STICK LOOK" : "WASD MOVE   SHIFT SPRINT   SPACE JUMP",
                    .62f, aspect);
        controlHint(triangles, pad ? "A JUMP   B CROUCH   L STICK SPRINT" : "CTRL CROUCH   SPRINT AND CROUCH TO SLIDE",
                    .68f, aspect);
        controlHint(triangles, pad ? "X GRAB OR DROP   RT FIRE OR THROW" : "E GRAB OR DROP   CLICK FIRE OR THROW", .74f,
                    aspect);
        controlHint(triangles, pad ? "LT AIM   BACK RESET   START HELP" : "RMB AIM   R RESET   ESC FREE CURSOR", .80f,
                    aspect);
    } else if (!mouseCaptured && !pad) {
        controlHint(triangles, "CLICK TO LOOK   F1 CONTROLS", .83f, aspect);
    } else if (physics.holding()) {
        controlHint(triangles, pad ? "X DROP   RT THROW" : "E DROP   CLICK THROW", .19f, aspect);
    } else if (physics.canGrab(position, forwardVector())) {
        controlHint(triangles, pad ? "X PICK UP" : "E PICK UP", .19f, aspect);
    }
    const Vec3 crosshair = shotFlash > 0.0f ? Vec3{1.0f, 0.70f, 0.24f} : Vec3{0.82f, 0.94f, 0.90f};
    const float gap = scopeAmount > 0.5f ? 0.013f : 0.020f;
    const float length = scopeAmount > 0.5f ? 0.025f : 0.040f;
    addDisc2D(triangles, {0.0f, 0.0f, 0.0f}, 0.0038f, aspect, crosshair, 20);
    addLine2D(lines, {-length / aspect, 0.0f, 0.0f}, {-gap / aspect, 0.0f, 0.0f}, crosshair);
    addLine2D(lines, {gap / aspect, 0.0f, 0.0f}, {length / aspect, 0.0f, 0.0f}, crosshair);
    addLine2D(lines, {0.0f, -length, 0.0f}, {0.0f, -gap, 0.0f}, crosshair);
    addLine2D(lines, {0.0f, gap, 0.0f}, {0.0f, length, 0.0f}, crosshair);

    if (scopeAmount > 0.02f) {
        const float radius = 0.68f + scopeAmount * 0.06f;
        const Vec3 scopeColor{0.34f, 0.78f, 0.72f};
        addAnnulus2D(triangles, radius, 0.0065f, aspect, scopeColor, 128);
        addLine2D(lines, {-radius / aspect, 0.0f, 0.0f}, {radius / aspect, 0.0f, 0.0f}, scopeColor);
        addLine2D(lines, {0.0f, -radius, 0.0f}, {0.0f, radius, 0.0f}, scopeColor);
    }
}

void Game::buildStaticMeshes()
{
    addGround(staticWorldTriangles);
    addWorldGeometry(staticWorldTriangles);

    auto place = [&](const char *model, float x, float z, float yaw = 0.f) {
        models.append(staticWorldTriangles, model, {x, terrainHeightAt(x, z), z}, 1, yaw);
        const bool tower = std::string_view(model) == "lookout";
        Vec3 center = rotateY({0, 0, tower ? 3.f : 0.f}, yaw) + Vec3{x, 0, z};
        stationFootprints.push_back({center, tower ? Vec3{5, 8, 12} : Vec3{10, 6, 12}, {}});
    };
    place("lookout", 8, 64);
    place("lodge", 24, 66, -14);
    place("lodge", -53, -55, 34);
    place("lookout", 37, -46, 75);
    place("lodge", -73, 15, 90);
    place("lookout", -27, -14, -40);
    addNature(staticWorldTriangles);

    const float mirrorGround = terrainHeightAt(0.0f, MirrorZ);
    const float mirrorWidth = 26.0f;
    const float mirrorHeight = 8.2f;
    const float y0 = mirrorGround + 0.55f;
    const float y1 = mirrorGround + mirrorHeight;
    const float z = MirrorFaceZ;
    const Vec3 color{1.0f, 1.0f, 1.0f};
    addTriangle(staticMirrorMaskTriangles, {-mirrorWidth * 0.5f, y0, z}, {mirrorWidth * 0.5f, y0, z},
                {mirrorWidth * 0.5f, y1, z}, color);
    addTriangle(staticMirrorMaskTriangles, {-mirrorWidth * 0.5f, y0, z}, {mirrorWidth * 0.5f, y1, z},
                {-mirrorWidth * 0.5f, y1, z}, color);

    addMirror(staticMirrorTriangles, staticMirrorLines);
    // Collision uses the visible triangles, including the open lodge and each stair tread.
    auto collision = staticWorldTriangles;
    collision.insert(collision.end(), staticMirrorTriangles.begin(), staticMirrorTriangles.end());
    collision.insert(collision.end(), staticMirrorMaskTriangles.begin(), staticMirrorMaskTriangles.end());
    physics.addScenery(collision);
    addGroundCover(staticWorldTriangles);
    addHorizon(staticWorldTriangles);
    for (Animal &animal : animals) {
        animal.body = physics.addWildlife(animal.position, animal.scale, animal.kind);
        physics.poseWildlife(animal.body, animal.position, animal.yaw);
    }
    initialAnimals = animals;
    auto load = [&](float x, float z, float y, bool round = false) {
        cargo.push_back({physics.addCargo({x, terrainHeightAt(x, z) + y, z}, round), round});
    };
    load(18.2f, 78.6f, .45f);
    load(18.2f, 78.6f, 1.33f);
    load(19.36f, 78.6f, .45f);
    load(19.36f, 78.6f, 1.45f, true);
    load(14.7f, 79.55f, .6f, true);
    load(8, 62, 5.f);
    load(24, 68, .5f);
    load(23.7f, 67, 1.f, true);
}

void Game::reset()
{
    animals = initialAnimals;
    for (const auto &a : animals)
        physics.poseWildlife(a.body, a.position, a.yaw);
    worldTime = 0;
    physics.resetCargo();
    physics.spawnPlayer({16, terrainHeightAt(16, 83) + .02f, 83});
    position = physics.eye();
    yaw = -90.f;
    pitch = -4.f;
    shotFlash = walkCycle = crouchAmount = scopeAmount = fireCooldown = 0;
    accumulator = 0;
    totalShots = 0;
    walking = scoped = false;
    flyingBullets.clear();
    bulletMarks.clear();
}

void Game::updateAnimals(float deltaSeconds)
{
    for (size_t i = 0; i < animals.size(); ++i) {
        Animal &animal = animals[i];
        const float radius = (animal.kind == 0 ? 1.22f : animal.kind == 1 ? 1.08f : 0.52f) * animal.scale;
        const int seedBase = int(worldTime * 100.0f) + int(i) * 997;

        animal.turnTimer -= deltaSeconds;
        if (animal.turnTimer <= 0.0f) {
            const float turn = (deterministic01(seedBase + 11) - 0.5f) * 150.0f;
            animal.targetYaw = wrapDegrees(animal.yaw + turn);
            animal.turnTimer = 0.55f + deterministic01(seedBase + 23) * 2.25f;
        }

        const float edge = WorldHalfSize - 18.0f;
        if (std::abs(animal.position.x) > edge || std::abs(animal.position.z) > edge) {
            animal.targetYaw = yawForDirection(-animal.position.x, -animal.position.z);
            animal.turnTimer = std::min(animal.turnTimer, 0.45f);
        }

        const float yawDelta = wrapDegrees(animal.targetYaw - animal.yaw);
        animal.yaw = wrapDegrees(animal.yaw + clamp(yawDelta, -95.0f * deltaSeconds, 95.0f * deltaSeconds));

        const float yawRad = animal.yaw * DegToRad;
        const Vec3 direction{std::cos(yawRad), 0.0f, -std::sin(yawRad)};
        const float moveSpeed = (animal.kind == 2 ? 1.6f : animal.kind == 1 ? 0.9f : 1.2f) * animal.speed;
        Vec3 candidate = animal.position + direction * moveSpeed * deltaSeconds;

        const Vec3 feeler = candidate + Vec3{0, .42f * animal.scale, 0};
        if (animalPositionBlocked(candidate.x, candidate.z, radius) ||
            physics.cast(feeler, feeler + direction * (radius + .25f), true).body >= 0) {
            const float turn = 105.0f + deterministic01(seedBase + 37) * 120.0f;
            animal.targetYaw = wrapDegrees(animal.yaw + turn);
            animal.yaw = animal.targetYaw;
            animal.turnTimer = 0.35f + deterministic01(seedBase + 41) * 0.8f;
            const float newYawRad = animal.yaw * DegToRad;
            const Vec3 newDirection{std::cos(newYawRad), 0.0f, -std::sin(newYawRad)};
            candidate = animal.position + newDirection * moveSpeed * deltaSeconds;
        }

        if (!animalPositionBlocked(candidate.x, candidate.z, radius)) {
            animal.position.x = clamp(candidate.x, -WorldHalfSize + 7.0f, WorldHalfSize - 7.0f);
            animal.position.z = clamp(candidate.z, -WorldHalfSize + 7.0f, WorldHalfSize - 7.0f);
            animal.position.y = terrainHeightAt(animal.position.x, animal.position.z) + 0.04f;
        }
    }
}

void Game::releaseControls()
{
    mouseCaptured = scoped = triggerDown = false;
    physics.clearInput();
}

void Game::usePrimary()
{
    if (physics.holding()) {
        physics.release(true, forwardVector());
        return;
    }
    if (fireCooldown > 0)
        return;
    ++totalShots;
    fireCooldown = .16f;
    shotFlash = 1;
    flyingBullets.push_back({position, forwardVector() * 72.f, position, 0});
}

void Game::simulate(float dt, const MotionInput &input)
{
    worldTime += dt;
    updateAnimals(dt);
    for (const auto &animal : animals)
        physics.poseWildlife(animal.body, animal.position, animal.yaw);
    physics.step(dt, input, forwardVector());
    position = physics.eye();
    if (position.y < -20 || std::abs(position.x) > WorldHalfSize || std::abs(position.z) > WorldHalfSize) {
        physics.spawnPlayer({16, terrainHeightAt(16, 83), 83});
        position = physics.eye();
    }
    crouchAmount = physics.crouch();
    scopeAmount += (float(input.aim) - scopeAmount) * (1 - std::exp(-15 * dt));
    walking = physics.onGround() && physics.speed() > .35f;
    if (walking)
        walkCycle += physics.speed() * dt * 1.3f;
    fireCooldown = std::max(0.f, fireCooldown - dt);
    shotFlash = std::max(0.f, shotFlash - 6 * dt);
    for (auto &mark : bulletMarks)
        mark.age += dt;
    for (auto bolt = flyingBullets.begin(); bolt != flyingBullets.end();) {
        bolt->previous = bolt->position;
        bolt->velocity.y -= 5.5f * dt;
        bolt->position += bolt->velocity * dt;
        bolt->age += dt;
        auto hit = physics.cast(bolt->previous, bolt->position);
        if (hit.body >= 0) {
            physics.impact(hit, bolt->velocity.normalized() * 13.f);
            bulletMarks.push_back({physics.transformPoint(hit.body, hit.point, true),
                                   physics.transformNormal(hit.body, hit.normal, true), 0, hit.body});
            if (bulletMarks.size() > 120)
                bulletMarks.erase(bulletMarks.begin());
        }
        if (hit.body >= 0 || bolt->age > 4.f)
            bolt = flyingBullets.erase(bolt);
        else
            ++bolt;
    }
}

void Game::addActors(std::vector<Vertex> &triangles) const
{
    static const std::array<std::string, 3> species{"stag", "boar", "hare"};
    for (const Animal &a : animals) {
        float gait = worldTime * a.speed * (a.kind == 2 ? 11.f : 7.5f) + a.phase;
        models.append(triangles, species[a.kind], a.position, a.scale, a.yaw, gait);
    }
    for (auto [id, round] : cargo) {
        for (const auto &part : models.parts(round ? "buoy" : "case"))
            for (const auto &v : part.vertices)
                triangles.push_back(
                    {physics.transformPoint(id, v.position), v.color, physics.transformNormal(id, v.normal)});
    }
}

void Game::addNature(std::vector<Vertex> &out) const
{
    auto tree = [&](float x, float z, int seed) {
        models.append(out, seed % 2 ? "fir1" : "fir0", {x, terrainHeightAt(x, z), z},
                      .78f + deterministic01(seed * 19) * .62f, deterministic01(seed * 11) * 360);
    };
    for (int i = 0; i < 105; ++i) {
        const float x = -142 + 284 * deterministic01(i * 41 + 2), z = -142 + 284 * deterministic01(i * 47 + 8);
        if (animalPositionBlocked(x, z, 2) || (x > -5 && x < 37 && z > 48 && z < 87))
            continue;
        tree(x, z, i);
    }
    tree(-.6f, 69, 33);
    tree(3, 56, 34);
    tree(7, 47, 15);
    tree(17, 54, 29);
    tree(19, 46, 30);
    tree(34, 63, 71);
    tree(38, 68, 92);
    tree(35, 78, 62);
    tree(26, 55, 41);
    tree(2, 76, 4);
    tree(32, 72, 5);
    tree(29, 59, 8);
    tree(1, 61, 9);
    for (int i = 0; i < 68; ++i) {
        float x = -141 + 282 * deterministic01(i * 53 + 1), z = -141 + 282 * deterministic01(i * 59 + 4);
        if ((x > 3 && x < 32 && z > 55 && z < 86) || animalPositionBlocked(x, z, 1))
            continue;
        models.append(out, "boulder", {x, terrainHeightAt(x, z), z}, .5f + deterministic01(i * 23) * 1.7f, i * 37.f);
    }
}

void Game::addGroundCover(std::vector<Vertex> &out) const
{
    for (int i = 0; i < 75; ++i) {
        float x = -5 + 43 * deterministic01(i * 67 + 17), z = 46 + 44 * deterministic01(i * 73 + 9);
        if (trail(x, z) > .25f || animalPositionBlocked(x, z, .5f))
            continue;
        models.append(out, "fern", {x, terrainHeightAt(x, z), z}, .55f + deterministic01(i * 43) * .85f, i * 31.f);
    }
    for (int i = 0; i < 2400; ++i) {
        const float x = -145 + 290 * deterministic01(i * 17 + 5), z = -145 + 290 * deterministic01(i * 29 + 11);
        if (trail(x, z) > .55f)
            continue;
        const float h = .22f + .37f * deterministic01(i * 31 + 9);
        const float y = terrainHeightAt(x, z) - .05f;
        for (int j = -1; j <= 1; ++j) {
            Vec3 root{x + j * .11f, y, z + .08f * j};
            addTriangle(out, root - Vec3{.08f, 0, .05f}, root + Vec3{.08f, 0, .05f}, root + Vec3{.18f * j, h, .09f},
                        {.18f, .24f + .09f * deterministic01(i), .075f});
        }
    }
}

void Game::addHorizon(std::vector<Vertex> &out) const
{
    constexpr int count = 112;
    auto ridge = [&](int i, int layer) {
        float a = 2 * Pi * (i % count) / count;
        float radius = 158.f + layer * 18.f + deterministic01(i % count + 14) * 9;
        float peaks = .5f + .5f * std::cos(7 * a + std::sin(3 * a));
        float height = layer * (10 + peaks * 16 + deterministic01(i % count + 82) * 10);
        return Vec3{std::cos(a) * radius, height - 3, std::sin(a) * radius};
    };
    for (int layer = 0; layer < 2; ++layer)
        for (int i = 0; i < count; ++i) {
            Vec3 a = ridge(i, layer), b = ridge(i + 1, layer), c = ridge(i + 1, layer + 1), d = ridge(i, layer + 1);
            Vec3 rock = layer ? Vec3{.23f, .27f, .29f} : Vec3{.095f, .16f, .135f};
            addTriangle(out, a, b, d, rock);
            addTriangle(out, b, c, d, rock * 1.14f);
            if (layer && d.y > 49) {
                Vec3 edge = d + (a - d) * .28f;
                addTriangle(out, edge + Vec3{0, .04f, 0}, d + (b - d) * .17f + Vec3{0, .04f, 0}, d + Vec3{0, .04f, 0},
                            {.72f, .78f, .76f});
            }
        }
}

void Game::addViewInstrument(std::vector<Vertex> &triangles) const
{
    if (physics.holding() || scopeAmount > .97f)
        return;
    const Vec3 f = forwardVector(), r = rightVector(), up = cross(r, f);
    const float bob = walking ? std::sin(walkCycle) * .009f : 0;
    const Vec3 base = position + f * (.49f - shotFlash * .07f) + r * .26f - up * (.215f + scopeAmount * .4f + bob);
    auto orient = [&](Vec3 v) { return r * v.x + up * v.y - f * v.z; };
    for (const char *name : {"caster", "glove"})
        for (const auto &part : models.parts(name))
            for (const auto &v : part.vertices)
                triangles.push_back({base + orient(v.position) * .58f, v.color, orient(v.normal)});
}

} // namespace vws
