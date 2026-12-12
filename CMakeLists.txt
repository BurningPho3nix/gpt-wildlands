cmake_minimum_required(VERSION 3.21)

project(VulkanWorldShooter
    VERSION 0.1.0
    LANGUAGES CXX
)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_CONFIGURATION_TYPES AND NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

find_package(PkgConfig REQUIRED)
find_package(SDL3 CONFIG REQUIRED)
pkg_check_modules(VULKAN REQUIRED vulkan)
pkg_check_modules(SHADERC REQUIRED shaderc)

find_package(Bullet QUIET)
if(NOT BULLET_FOUND)
    include(FetchContent)
    if(POLICY CMP0135)
        cmake_policy(SET CMP0135 NEW)
    endif()
    FetchContent_Declare(bullet
        URL https://deb.debian.org/debian/pool/main/b/bullet/bullet_3.24+dfsg.orig.tar.xz
        URL_HASH SHA256=43c1edae2024ba18bb5d7bfd3bb2394b066a79151a29789504a2d8efcdc333d7
        SOURCE_SUBDIR source-only)
    FetchContent_MakeAvailable(bullet)
    set(BULLET_PHYSICS_SOURCE_DIR "${bullet_SOURCE_DIR}")
    set(BULLET_INCLUDE_DIRS "${bullet_SOURCE_DIR}/src")
    set(BULLET_VERSION 3.24)
    foreach(component LinearMath BulletCollision BulletDynamics)
        add_subdirectory("${bullet_SOURCE_DIR}/src/${component}"
                         "${bullet_BINARY_DIR}/${component}" EXCLUDE_FROM_ALL)
    endforeach()
    set(BULLET_LIBRARIES BulletDynamics BulletCollision LinearMath)
endif()

set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
    assets/field_station.obj assets/field_station.mtl)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/assets/field_station.obj" STATION_OBJ)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/assets/field_station.mtl" STATION_MTL)
configure_file(src/model_data.hpp.in generated/model_data.hpp @ONLY)

add_library(field-world STATIC src/models.cpp src/physics.cpp)
target_include_directories(field-world
    PUBLIC src ${BULLET_INCLUDE_DIRS}
    PRIVATE ${CMAKE_CURRENT_BINARY_DIR}/generated)
target_link_libraries(field-world PUBLIC ${BULLET_LIBRARIES})

add_library(field-game STATIC src/game.cpp)
target_link_libraries(field-game PUBLIC field-world SDL3::SDL3)

add_executable(vulkan-world-shooter
    src/vulkan_app.cpp
    src/main.cpp
    src/game.hpp
    src/math.hpp
    src/shaders.hpp
    src/types.hpp
    src/vulkan_app.hpp
)

target_include_directories(vulkan-world-shooter
    PRIVATE
        ${VULKAN_INCLUDE_DIRS}
        ${SHADERC_INCLUDE_DIRS}
)

target_compile_options(vulkan-world-shooter
    PRIVATE
        ${VULKAN_CFLAGS_OTHER}
        ${SHADERC_CFLAGS_OTHER}
)

target_link_libraries(vulkan-world-shooter
    PRIVATE
        SDL3::SDL3
        ${VULKAN_LIBRARIES}
        field-game
        ${SHADERC_LIBRARIES}
)

include(CTest)
if(BUILD_TESTING)
    add_executable(field-world-tests tests/physics.cpp)
    target_link_libraries(field-world-tests PRIVATE field-world)
    add_test(NAME field-world-physics COMMAND field-world-tests)
    add_executable(field-controls-tests tests/controls.cpp)
    target_link_libraries(field-controls-tests PRIVATE field-game)
    add_test(NAME field-controls COMMAND field-controls-tests)
endif()
