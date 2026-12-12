#pragma once

#include <shaderc/shaderc.hpp>

#include <cstdint>
#include <cstring>
#include <stdexcept>
#include <string>
#include <vector>

namespace vws {

inline std::vector<uint32_t> compileShader(const char *source, shaderc_shader_kind kind, const char *name)
{
    shaderc::Compiler compiler;
    shaderc::CompileOptions options;
    options.SetTargetEnvironment(shaderc_target_env_vulkan, shaderc_env_version_vulkan_1_0);
    options.SetOptimizationLevel(shaderc_optimization_level_performance);
    const auto result = compiler.CompileGlslToSpv(source, std::strlen(source), kind, name, options);
    if (result.GetCompilationStatus() != shaderc_compilation_status_success) {
        throw std::runtime_error(result.GetErrorMessage());
    }
    return {result.cbegin(), result.cend()};
}

inline const std::string ShaderCommon = R"(
#version 450
layout(push_constant) uniform PushConstants {
    mat4 mvp;
    vec4 cameraPos;
    vec4 fogColor;
    vec4 reflectionClip;
} pc;
const vec3 sun = normalize(vec3(-0.55, 0.84, 0.45));
vec3 sunCoords(vec3 p) {
    vec3 right = normalize(cross(vec3(0,1,0),sun));
    vec3 up = cross(sun,right);
    vec3 q = p-floor(pc.cameraPos.xyz);
    return vec3(dot(q,right)/112.0, dot(q,up)/112.0, -dot(q,sun)/240.0)+0.5;
}
)";
inline const std::string VertexShader = ShaderCommon + R"(
layout(location = 0) in vec3 inPosition;
layout(location = 1) in vec3 inColor;
layout(location = 2) in vec3 inNormal;
layout(location = 0) out vec3 fragColor;
layout(location = 1) out vec3 fragWorldPos;
layout(location = 2) out vec3 fragNormal;
void main() {
    vec3 p=inPosition, n=inNormal;
    if (pc.reflectionClip.z>1.5 || pc.reflectionClip.w>1.5) {
        p.z=2.0*pc.reflectionClip.x-p.z;
        n.z=-n.z;
    }
    if (pc.reflectionClip.w>0.5) {
        vec3 s=sunCoords(p);
        gl_Position=vec4(s.xy*2.0-1.0,s.z,1);
    } else gl_Position=pc.mvp*vec4(p,1);
    fragColor=inColor;
    fragWorldPos=p;
    fragNormal=n;
}
)";

inline const std::string FragmentShader = ShaderCommon + R"(
layout(binding=0) uniform sampler2DShadow sunDepth;
layout(location = 0) in vec3 fragColor;
layout(location = 1) in vec3 fragWorldPos;
layout(location = 2) in vec3 fragNormal;
layout(location = 0) out vec4 outColor;
void main() {
    if (pc.reflectionClip.z > 0.5 && (fragWorldPos.z - pc.reflectionClip.x) * pc.reflectionClip.y < -0.01) {
        discard;
    }

    vec3 N = fragNormal;
    float normalLen = length(N);

    // If normal is zero-length (lines, overlay), pass color through without lighting
    if (normalLen < 0.01) {
        outColor = vec4(fragColor, 1.0);
        return;
    }

    bool reflected = pc.reflectionClip.z > 0.5;
    vec3 p = fragWorldPos;
    if (reflected) {
        p.z = 2.0*pc.reflectionClip.x-p.z;
        N.z = -N.z;
    }
    N = normalize(N);
    float incidence = max(dot(N,sun),0.0);
    vec3 light = sunCoords(p + N*0.027);
    float visibility = 1.0;
    if (incidence>0.0 && all(greaterThan(light,vec3(0))) && all(lessThan(light,vec3(1)))) {
        float bias = 0.00025 + (1.0-incidence)*0.00135;
        float filtered = texture(sunDepth,vec3(light.xy,light.z-bias));
        float edge = max(abs(light.x-.5),abs(light.y-.5));
        visibility = mix(filtered,1.0,smoothstep(.44,.50,edge));
    }
    vec3 ambient = mix(vec3(.24,.21,.20),vec3(.42,.48,.52),N.y*.5+.5);
    vec3 lighting = ambient + vec3(1.18,1.03,.79)*incidence*visibility;
    float grain = sin(p.x*2.15+p.z*.92)*sin(p.z*2.65-p.y*3.17);
    vec3 color = fragColor*(1.0+grain*.043)*lighting;
    vec3 eye = pc.cameraPos.xyz;
    if (reflected) eye.z=2.0*pc.reflectionClip.x-eye.z;
    vec3 halfDir=normalize(normalize(eye-p)+sun);
    color += vec3(.022,.021,.018)*pow(max(dot(N,halfDir),0.0),28.0)*visibility;
    float fog = smoothstep(35.0,268.0,length(eye-p));
    vec3 finalColor = mix(color,pc.fogColor.rgb,fog*.83);
    if (pc.cameraPos.w>.5) finalColor=pow(max(finalColor,vec3(0)),vec3(1.0/2.2));
    outColor = vec4(finalColor, 1.0);
}
)";

} // namespace vws
