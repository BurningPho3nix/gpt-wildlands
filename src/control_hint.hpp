#pragma once

#include "types.hpp"
#include <string_view>
#include <vector>

namespace vws
{

// Screen-space hint text. Coordinates use screen height so the type keeps its proportions.
inline void controlHint(std::vector<Vertex> &out, std::string_view text, float y, float aspect)
{
    static constexpr uint8_t letters[][5] = {
        {126, 9, 9, 9, 126},   {127, 73, 73, 73, 54}, {62, 65, 65, 65, 34},   {127, 65, 65, 34, 28},
        {127, 73, 73, 73, 65}, {127, 9, 9, 9, 1},     {62, 65, 73, 73, 122},  {127, 8, 8, 8, 127},
        {0, 65, 127, 65, 0},   {32, 64, 65, 63, 1},   {127, 8, 20, 34, 65},   {127, 64, 64, 64, 64},
        {127, 2, 12, 2, 127},  {127, 4, 8, 16, 127},  {62, 65, 65, 65, 62},   {127, 9, 9, 9, 6},
        {62, 65, 81, 33, 94},  {127, 9, 25, 41, 70},  {38, 73, 73, 73, 50},   {1, 1, 127, 1, 1},
        {63, 64, 64, 64, 63},  {31, 32, 64, 32, 31},  {127, 32, 24, 32, 127}, {99, 20, 8, 20, 99},
        {3, 4, 120, 4, 3},     {97, 81, 73, 69, 67}};
    auto rect = [&](float x, float top, float width, float height, Vec3 color) {
        Vec3 a{x / aspect, top, 0}, b{(x + width) / aspect, top, 0}, c{b.x, top + height, 0}, d{a.x, c.y, 0};
        for (const Vec3 &p : {a, b, c, a, c, d})
            out.push_back({p, color, {}});
    };
    const float px = std::min(.0037f, aspect * 1.78f / (6 * text.size() + 8));
    float width = (6 * text.size() - 1) * px;
    float x = -width / 2;
    rect(x - 3 * px, y - 2 * px, width + 6 * px, 11 * px, {.019f, .032f, .033f});
    for (char ch : text) {
        if (ch == '1' || (ch >= 'A' && ch <= 'Z')) {
            static constexpr uint8_t one[5] = {0, 66, 127, 64, 0};
            for (int col = 0; col < 5; ++col) {
                const auto bits = ch == '1' ? one[col] : letters[ch - 'A'][col];
                for (int row = 0; row < 7; ++row)
                    if (bits & (1 << row))
                        rect(x + col * px, y + row * px, px, px, {.90f, .85f, .69f});
            }
        }
        x += 6 * px;
    }
}
} // namespace vws
