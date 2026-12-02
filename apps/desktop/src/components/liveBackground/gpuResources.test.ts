import { afterEach, describe, expect, it, vi } from "vitest";
import { createGpuResources } from "./gpuResources";
import { webglFixture } from "./webglTestSupport";

afterEach(() => vi.restoreAllMocks());

describe("GPU resource ownership", () => {
  it("deletes both shaders when fragment compilation fails before allocating a program", () => {
    const { gl, api } = webglFixture();
    api.getShaderParameter.mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(createGpuResources(gl)).toBeNull();
    expect(api.deleteShader).toHaveBeenCalledTimes(2);
    expect(api.createProgram).not.toHaveBeenCalled();
    expect(api.createBuffer).not.toHaveBeenCalled();
  });

  it("cleans up when shader compilation throws", () => {
    const { gl, api } = webglFixture();
    api.shaderSource.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error("driver"); });
    expect(() => createGpuResources(gl)).toThrow("driver");
    expect(api.deleteShader).toHaveBeenCalledTimes(2);
    expect(api.createBuffer).not.toHaveBeenCalled();
  });

  it.each(["vertex-allocation", "vertex-compile", "fragment-allocation", "program-allocation", "link",
    "attribute", "uniform", "buffer-allocation", "buffer-upload"])("releases all allocated resources on %s failure", (failure) => {
    const { gl, api } = webglFixture();
    if (failure === "vertex-allocation") api.createShader.mockReturnValueOnce(null);
    if (failure === "vertex-compile") api.getShaderParameter.mockReturnValueOnce(false);
    if (failure === "fragment-allocation") api.createShader.mockReturnValueOnce({}).mockReturnValueOnce(null);
    if (failure === "program-allocation") api.createProgram.mockReturnValueOnce(null);
    if (failure === "link") api.getProgramParameter.mockReturnValueOnce(false);
    if (failure === "attribute") api.getAttribLocation.mockReturnValueOnce(-1);
    if (failure === "uniform") api.getUniformLocation.mockReturnValueOnce(null);
    if (failure === "buffer-allocation") api.createBuffer.mockReturnValueOnce(null);
    if (failure === "buffer-upload") api.bufferData.mockImplementationOnce(() => { throw new Error("upload"); });
    if (failure === "buffer-upload") expect(() => createGpuResources(gl)).toThrow("upload");
    else expect(createGpuResources(gl)).toBeNull();
    for (const [create, remove] of [[api.createShader, api.deleteShader], [api.createProgram, api.deleteProgram],
      [api.createBuffer, api.deleteBuffer]]) {
      const allocated = create.mock.results.filter((result) => result.type === "return" && result.value !== null);
      expect(remove.mock.calls.map(([resource]) => resource)).toEqual(expect.arrayContaining(allocated.map((result) => result.value)));
      expect(remove).toHaveBeenCalledTimes(allocated.length);
    }
  });

  it("uses one small triangle and releases buffer/program exactly once", () => {
    const { gl, api } = webglFixture();
    const gpu = createGpuResources(gl);
    expect(gpu).not.toBeNull();
    expect(api.bufferData.mock.calls[0][1]).toEqual(new Float32Array([-1, -1, 3, -1, -1, 3]));
    expect(api.deleteShader).toHaveBeenCalledTimes(2);
    expect(api.detachShader).toHaveBeenCalledTimes(2);
    gpu?.dispose();
    gpu?.dispose();
    expect(api.deleteBuffer).toHaveBeenCalledTimes(1);
    expect(api.deleteProgram).toHaveBeenCalledTimes(1);
    expect(api.useProgram).toHaveBeenLastCalledWith(null);
  });
});
