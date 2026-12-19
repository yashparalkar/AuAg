class ApiError(Exception):
    """An error whose message is safe, and written, to be shown to the user."""

    def __init__(self, message, status=400, code=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
