"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ServiceInputError = exports.runtimeProcess = void 0;
exports.errorMessage = errorMessage;
exports.parseServiceRequest = parseServiceRequest;
exports.runtimeProcess = process;
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
class ServiceInputError extends Error {
    status;
    constructor(message, status = 400) { super(message); this.status = status; }
}
exports.ServiceInputError = ServiceInputError;
function parseServiceRequest(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ServiceInputError('Request body must be an object');
    const fields = value;
    for (const field of ['topic', 'title', 'slug', 'excerpt', 'category', 'coverImage', 'type']) {
        if (fields[field] !== undefined && typeof fields[field] !== 'string')
            throw new ServiceInputError(`Invalid ${field}`);
    }
    if (fields.tags !== undefined && (!Array.isArray(fields.tags) || fields.tags.some((tag) => typeof tag !== 'string')))
        throw new ServiceInputError('Invalid tags');
    if (fields.readTime !== undefined && (typeof fields.readTime !== 'number' || !Number.isFinite(fields.readTime)))
        throw new ServiceInputError('Invalid readTime');
    if (fields.author !== undefined) {
        if (!fields.author || typeof fields.author !== 'object' || Array.isArray(fields.author))
            throw new ServiceInputError('Invalid author');
        for (const value of Object.values(fields.author))
            if (typeof value !== 'string')
                throw new ServiceInputError('Invalid author field');
    }
    if (fields.force !== undefined && !['boolean', 'string'].includes(typeof fields.force))
        throw new ServiceInputError('Invalid force flag');
    if (fields.threshold !== undefined && (!['number', 'string'].includes(typeof fields.threshold) || !Number.isFinite(Number(fields.threshold)) || Number(fields.threshold) < 0 || Number(fields.threshold) > 1))
        throw new ServiceInputError('Invalid threshold');
    return fields;
}
