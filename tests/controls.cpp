#include "game.hpp"
#include <iostream>
#include <stdexcept>

using namespace vws;

namespace
{
void require(bool ok, const char *message)
{
    if (!ok)
        throw std::runtime_error(message);
}
void pump(Game &game)
{
    SDL_Event event;
    while (SDL_PollEvent(&event))
        game.handleEvent(event);
}
void key(Game &game, SDL_Scancode code)
{
    SDL_Event event{};
    event.type = SDL_EVENT_KEY_DOWN;
    event.key.scancode = code;
    game.handleEvent(event);
}
void advance(Game &game, int frames, float dt)
{
    for (int i = 0; i < frames; ++i)
        game.update(dt);
}
void controls()
{
    Game game;
    advance(game, 60, 1.f / 120);
    const Vec3 start = game.cameraPosition();
    key(game, SDL_SCANCODE_SPACE);
    advance(game, 12, 1.f / 120);
    require(game.cameraPosition().y > start.y + .25f, "keyboard jump");
    key(game, SDL_SCANCODE_R);
    auto view = game.viewProjection(1).m;
    SDL_Event motion{};
    motion.type = SDL_EVENT_MOUSE_MOTION;
    motion.motion.xrel = 190;
    game.handleEvent(motion);
    require(game.viewProjection(1).m == view, "uncaptured mouse stays free");
    SDL_Event click{};
    click.type = SDL_EVENT_MOUSE_BUTTON_DOWN;
    click.button.button = SDL_BUTTON_LEFT;
    game.handleEvent(click);
    game.handleEvent(motion);
    require(game.viewProjection(1).m != view, "captured mouse changes aim");
    key(game, SDL_SCANCODE_ESCAPE);
    view = game.viewProjection(1).m;
    game.handleEvent(motion);
    require(game.viewProjection(1).m == view, "escape releases mouse look");

    SDL_VirtualJoystickDesc desc{};
    SDL_INIT_INTERFACE(&desc);
    desc.name = "Field Station Test Pad";
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    const auto id = SDL_AttachVirtualJoystick(&desc);
    require(id != 0, "attach virtual SDL gamepad");
    auto *stick = SDL_OpenJoystick(id);
    require(stick != nullptr, "open virtual SDL joystick");
    pump(game);
    SDL_SetJoystickVirtualAxis(stick, SDL_GAMEPAD_AXIS_LEFTY, -32767);
    SDL_UpdateJoysticks();
    pump(game);
    key(game, SDL_SCANCODE_R);
    advance(game, 30, 1.f / 30);
    const Vec3 atThirty = game.cameraPosition();
    require(atThirty.z < start.z - 3, "left stick moves the player forward");
    key(game, SDL_SCANCODE_R);
    advance(game, 120, 1.f / 120);
    require((game.cameraPosition() - atThirty).length() < .015f, "fixed physics agrees at 30 and 120 FPS");
    SDL_DetachVirtualJoystick(id);
    pump(game);
    SDL_CloseJoystick(stick);
    game.closePad();
}
} // namespace
int main()
{
    if (!SDL_Init(SDL_INIT_GAMEPAD))
        return 1;
    try {
        controls();
    } catch (const std::exception &e) {
        std::cerr << e.what() << '\n';
        SDL_Quit();
        return 1;
    }
    SDL_Quit();
}
