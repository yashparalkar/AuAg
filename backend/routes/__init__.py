from .assistant import bp as assistant
from .auth import bp as auth
from .mail import bp as mail

blueprints = [auth, mail, assistant]
