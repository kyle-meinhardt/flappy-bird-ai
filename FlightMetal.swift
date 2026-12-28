import Foundation
import Metal

struct Request: Decodable {
    let spec: [UInt32]
    let params: [Float]
    let seeds: [UInt32]
}

enum Failure: Error { case unavailable, invalid, allocation, execution }

func evaluate() throws {
    guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else {
        throw Failure.unavailable
    }
    let source = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
    let options = MTLCompileOptions()
    if #available(macOS 15.0, *) {
        options.mathMode = .safe
    } else {
        options.fastMathEnabled = false
    }
    let library = try device.makeLibrary(source: source, options: options)
    guard let kernel = library.makeFunction(name: "flights") else { throw Failure.unavailable }
    let pipeline = try device.makeComputePipelineState(function: kernel)
    let input = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
    let spec = input.spec
    guard spec.count == 13, spec[2] > 0, spec[0] == input.seeds.count else { throw Failure.invalid }
    let count = input.params.count / Int(spec[2]) * input.seeds.count
    let bytes = count * Int(spec[1]) * 4
    guard let output = device.makeBuffer(length: bytes, options: .storageModeShared),
          let params = device.makeBuffer(bytes: input.params, length: input.params.count * 4),
          let command = queue.makeCommandBuffer(),
          let encoder = command.makeComputeCommandEncoder() else { throw Failure.allocation }
    encoder.setComputePipelineState(pipeline)
    encoder.setBytes(spec, length: spec.count * 4, index: 0)
    encoder.setBuffer(params, offset: 0, index: 1)
    encoder.setBytes(input.seeds, length: input.seeds.count * 4, index: 2)
    encoder.setBuffer(output, offset: 0, index: 3)
    encoder.dispatchThreads(MTLSize(width: count, height: 1, depth: 1),
                            threadsPerThreadgroup: MTLSize(width: pipeline.threadExecutionWidth, height: 1, depth: 1))
    encoder.endEncoding()
    command.commit()
    command.waitUntilCompleted()
    guard command.status == .completed else { throw command.error ?? Failure.execution }
    try FileHandle.standardOutput.write(contentsOf: Data(bytesNoCopy: output.contents(), count: bytes, deallocator: .none))
    withExtendedLifetime(output) {}
}
do { try evaluate() } catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
