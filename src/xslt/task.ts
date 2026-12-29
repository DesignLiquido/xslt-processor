/**
 * A part of a transformation, written as a generator: `yield` runs another task, and gives its
 * result. It works like `async` and `await`, but without waiting for anything, so that functions
 * of the stylesheet, which XPath calls, can run any instruction.
 */
export type Task<T = void> = Generator<any, T, any>;

/**
 * Runs a task, and the ones that it runs, until the end.
 *
 * The tasks that wait for others are in an array, not in the call stack of JavaScript. So
 * templates can call themselves thousands of times.
 * @param task The task.
 * @returns The result of the task.
 */
export function runTask<T>(task: Task<T>): T {
    const waiting: Task<any>[] = [task];
    let result: any;
    let failure: { error: any } | null = null;

    while (waiting.length > 0) {
        const current = waiting[waiting.length - 1];
        try {
            const step: IteratorResult<any, any> = failure ? current.throw(failure.error) : current.next(result);
            failure = null;
            result = undefined;
            if (step.done) {
                waiting.pop();
                result = step.value;
            } else {
                waiting.push(step.value);
            }
        } catch (error) {
            waiting.pop();
            failure = { error };
        }
    }

    if (failure) {
        throw failure.error;
    }
    return result;
}
