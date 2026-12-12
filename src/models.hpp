#pragma once
#include "types.hpp"

#include <string>
#include <unordered_map>
#include <vector>

namespace vws
{

struct MeshPart {
    std::vector<Vertex> vertices;
    Vec3 pivot;
    int gait = 0;
};

class Models
{
  public:
    Models();
    void append(std::vector<Vertex> &out, const std::string &name, Vec3 origin, float scale = 1, float yaw = 0,
                float phase = 0) const;
    const std::vector<MeshPart> &parts(const std::string &name) const { return models.at(name); }

  private:
    std::unordered_map<std::string, std::vector<MeshPart>> models;
};

} // namespace vws
